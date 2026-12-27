// DXGI Desktop Duplication (IDXGIOutputDuplication) capture backend with hardware dirty rects
// and automatic fallback to GDI BitBlt when DDA is unavailable (RDP, lock screen, multi-adapter span).

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef COBJMACROS
#define COBJMACROS
#endif

#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define WIN_DXGI_MAX_OUTPUTS 16u
#define WIN_DXGI_MAX_DIRTY   64u

typedef struct WinRectRaw {
    int32_t  x;
    int32_t  y;
    uint32_t width;
    uint32_t height;
} WinRectRaw;

typedef struct DxgiOutputSlot {
    bool                    active;
    bool                    has_frame;
    int32_t                 mon_x;
    int32_t                 mon_y;
    uint32_t                mon_w;
    uint32_t                mon_h;
    ID3D11Device           *dev;
    ID3D11DeviceContext    *ctx;
    IDXGIOutputDuplication *dupl;
    ID3D11Texture2D        *staging;
    uint8_t                *last_rgba;
    uint64_t                last_cap;
} DxgiOutputSlot;

static SRWLOCK        g_dxgi_lock = SRWLOCK_INIT;
static DxgiOutputSlot g_dxgi_slots[WIN_DXGI_MAX_OUTPUTS];

static void dxgi_slot_reset(DxgiOutputSlot *s) {
    if (!s) return;
    if (s->dupl)    { IDXGIOutputDuplication_Release(s->dupl); s->dupl = NULL; }
    if (s->staging) { ID3D11Texture2D_Release(s->staging); s->staging = NULL; }
    if (s->ctx)     { ID3D11DeviceContext_Release(s->ctx); s->ctx = NULL; }
    if (s->dev)     { ID3D11Device_Release(s->dev); s->dev = NULL; }
    if (s->last_rgba) { free(s->last_rgba); s->last_rgba = NULL; }
    s->last_cap = 0;
    s->has_frame = false;
    s->active = false;
}

static bool rect_contained_in(int32_t x, int32_t y, uint32_t w, uint32_t h, int32_t mx, int32_t my, uint32_t mw, uint32_t mh) {
    int64_t r = (int64_t)x + (int64_t)w;
    int64_t b = (int64_t)y + (int64_t)h;
    int64_t mr = (int64_t)mx + (int64_t)mw;
    int64_t mb = (int64_t)my + (int64_t)mh;
    return (int64_t)x >= (int64_t)mx && (int64_t)y >= (int64_t)my && r <= mr && b <= mb;
}

static DxgiOutputSlot *dxgi_find_or_init_slot(int32_t x, int32_t y, uint32_t w, uint32_t h) {
    for (uint32_t i = 0; i < WIN_DXGI_MAX_OUTPUTS; ++i) {
        if (g_dxgi_slots[i].active &&
            rect_contained_in(x, y, w, h, g_dxgi_slots[i].mon_x, g_dxgi_slots[i].mon_y, g_dxgi_slots[i].mon_w, g_dxgi_slots[i].mon_h)) {
            return &g_dxgi_slots[i];
        }
    }

    IDXGIFactory1 *factory = NULL;
    if (FAILED(CreateDXGIFactory1(&IID_IDXGIFactory1, (void **)&factory)) || !factory) {
        return NULL;
    }

    DxgiOutputSlot *chosen = NULL;
    for (UINT a = 0; !chosen; ++a) {
        IDXGIAdapter1 *adapter = NULL;
        if (IDXGIFactory1_EnumAdapters1(factory, a, &adapter) == DXGI_ERROR_NOT_FOUND) {
            break;
        }
        if (!adapter) continue;

        for (UINT o = 0; !chosen; ++o) {
            IDXGIOutput *output = NULL;
            if (IDXGIAdapter1_EnumOutputs(adapter, o, &output) == DXGI_ERROR_NOT_FOUND) {
                break;
            }
            if (!output) continue;

            DXGI_OUTPUT_DESC desc;
            memset(&desc, 0, sizeof(desc));
            if (SUCCEEDED(IDXGIOutput_GetDesc(output, &desc)) && desc.AttachedToDesktop) {
                int32_t mx = (int32_t)desc.DesktopCoordinates.left;
                int32_t my = (int32_t)desc.DesktopCoordinates.top;
                int32_t mw_i = (int32_t)(desc.DesktopCoordinates.right - desc.DesktopCoordinates.left);
                int32_t mh_i = (int32_t)(desc.DesktopCoordinates.bottom - desc.DesktopCoordinates.top);
                if (mw_i > 0 && mh_i > 0 && rect_contained_in(x, y, w, h, mx, my, (uint32_t)mw_i, (uint32_t)mh_i)) {
                    // Find a free slot.
                    DxgiOutputSlot *slot = NULL;
                    for (uint32_t i = 0; i < WIN_DXGI_MAX_OUTPUTS; ++i) {
                        if (!g_dxgi_slots[i].active) {
                            slot = &g_dxgi_slots[i];
                            break;
                        }
                    }
                    if (!slot) {
                        dxgi_slot_reset(&g_dxgi_slots[0]);
                        slot = &g_dxgi_slots[0];
                    }

                    D3D_FEATURE_LEVEL fl = D3D_FEATURE_LEVEL_11_0;
                    ID3D11Device *dev = NULL;
                    ID3D11DeviceContext *ctx = NULL;
                    HRESULT hr = D3D11CreateDevice(
                        (IDXGIAdapter *)adapter,
                        D3D_DRIVER_TYPE_UNKNOWN,
                        NULL,
                        D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                        NULL, 0,
                        D3D11_SDK_VERSION,
                        &dev, &fl, &ctx
                    );
                    if (SUCCEEDED(hr) && dev && ctx) {
                        IDXGIOutput1 *out1 = NULL;
                        hr = IDXGIOutput_QueryInterface(output, &IID_IDXGIOutput1, (void **)&out1);
                        if (SUCCEEDED(hr) && out1) {
                            IDXGIOutputDuplication *dupl = NULL;
                            hr = IDXGIOutput1_DuplicateOutput(out1, (IUnknown *)dev, &dupl);
                            IDXGIOutput1_Release(out1);
                            if (SUCCEEDED(hr) && dupl) {
                                D3D11_TEXTURE2D_DESC td;
                                memset(&td, 0, sizeof(td));
                                td.Width = (UINT)mw_i;
                                td.Height = (UINT)mh_i;
                                td.MipLevels = 1;
                                td.ArraySize = 1;
                                td.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
                                td.SampleDesc.Count = 1;
                                td.Usage = D3D11_USAGE_STAGING;
                                td.CPUAccessFlags = D3D11_CPU_ACCESS_READ;

                                ID3D11Texture2D *staging = NULL;
                                hr = ID3D11Device_CreateTexture2D(dev, &td, NULL, &staging);
                                uint64_t need = (uint64_t)(uint32_t)mw_i * (uint64_t)(uint32_t)mh_i * 4u;
                                uint8_t *buf = SUCCEEDED(hr) ? (uint8_t *)malloc((size_t)need) : NULL;
                                if (SUCCEEDED(hr) && staging && buf) {
                                    slot->active = true;
                                    slot->has_frame = false;
                                    slot->mon_x = mx;
                                    slot->mon_y = my;
                                    slot->mon_w = (uint32_t)mw_i;
                                    slot->mon_h = (uint32_t)mh_i;
                                    slot->dev = dev;
                                    slot->ctx = ctx;
                                    slot->dupl = dupl;
                                    slot->staging = staging;
                                    slot->last_rgba = buf;
                                    slot->last_cap = need;
                                    chosen = slot;
                                } else {
                                    if (buf) free(buf);
                                    if (staging) ID3D11Texture2D_Release(staging);
                                    IDXGIOutputDuplication_Release(dupl);
                                    ID3D11DeviceContext_Release(ctx);
                                    ID3D11Device_Release(dev);
                                }
                            } else {
                                ID3D11DeviceContext_Release(ctx);
                                ID3D11Device_Release(dev);
                            }
                        } else {
                            ID3D11DeviceContext_Release(ctx);
                            ID3D11Device_Release(dev);
                        }
                    }
                }
            }
            IDXGIOutput_Release(output);
        }
        IDXGIAdapter1_Release(adapter);
    }

    IDXGIFactory1_Release(factory);
    return chosen;
}

static void push_clipped_dirty(
    const RECT *mon_rc,
    int32_t rel_x, int32_t rel_y, uint32_t req_w, uint32_t req_h,
    WinRectRaw *out_dirty, uint32_t dirty_cap, uint32_t *io_count
) {
    if (!out_dirty || !io_count || *io_count >= dirty_cap) return;
    int64_t l = (int64_t)mon_rc->left - (int64_t)rel_x;
    int64_t t = (int64_t)mon_rc->top - (int64_t)rel_y;
    int64_t r = (int64_t)mon_rc->right - (int64_t)rel_x;
    int64_t b = (int64_t)mon_rc->bottom - (int64_t)rel_y;
    if (l < 0) l = 0;
    if (t < 0) t = 0;
    if (r > (int64_t)req_w) r = (int64_t)req_w;
    if (b > (int64_t)req_h) b = (int64_t)req_h;
    if (r <= l || b <= t) return;

    WinRectRaw *slot = &out_dirty[(*io_count)++];
    slot->x = (int32_t)l;
    slot->y = (int32_t)t;
    slot->width = (uint32_t)(r - l);
    slot->height = (uint32_t)(b - t);
}

static void crop_rgba_from_monitor(
    const DxgiOutputSlot *slot,
    int32_t rel_x, int32_t rel_y, uint32_t w, uint32_t h,
    uint8_t *out_rgba
) {
    uint64_t src_stride = (uint64_t)slot->mon_w * 4u;
    uint64_t dst_stride = (uint64_t)w * 4u;
    for (uint32_t row = 0; row < h; ++row) {
        uint64_t sy = (uint64_t)(uint32_t)(rel_y + (int32_t)row);
        uint64_t sx = (uint64_t)(uint32_t)rel_x;
        memcpy(out_rgba + (uint64_t)row * dst_stride, slot->last_rgba + sy * src_stride + sx * 4u, (size_t)dst_stride);
    }
}

/// Attempts DXGI Desktop Duplication capture of `[x, y, width, height]` into `out_rgba`.
/// Returns `true` if satisfied by DXGI DDA, `false` if caller should fall back to GDI BitBlt.
bool win_dxgi_try_capture_rect(
    int32_t     x,
    int32_t     y,
    uint32_t    width,
    uint32_t    height,
    uint8_t    *out_rgba,
    WinRectRaw *out_dirty,
    uint32_t    dirty_cap,
    uint32_t   *out_dirty_count
) {
    if (out_dirty_count) *out_dirty_count = 0u;
    if (!out_rgba || width == 0u || height == 0u) return false;

    AcquireSRWLockExclusive(&g_dxgi_lock);

    DxgiOutputSlot *slot = dxgi_find_or_init_slot(x, y, width, height);
    if (!slot) {
        ReleaseSRWLockExclusive(&g_dxgi_lock);
        return false;
    }

    int32_t rel_x = x - slot->mon_x;
    int32_t rel_y = y - slot->mon_y;

    DXGI_OUTDUPL_FRAME_INFO info;
    memset(&info, 0, sizeof(info));
    IDXGIResource *res = NULL;
    // Wait briefly for the first frame after DuplicateOutput; 0 ms non-blocking on subsequent frames.
    UINT timeout_ms = slot->has_frame ? 0u : 50u;
    HRESULT hr = IDXGIOutputDuplication_AcquireNextFrame(slot->dupl, timeout_ms, &info, &res);

    if (hr == DXGI_ERROR_WAIT_TIMEOUT) {
        if (slot->has_frame) {
            crop_rgba_from_monitor(slot, rel_x, rel_y, width, height, out_rgba);
            if (out_dirty_count) *out_dirty_count = 0u;
            ReleaseSRWLockExclusive(&g_dxgi_lock);
            return true;
        }
        // Static screen immediately after init: let GDI seed this capture.
        ReleaseSRWLockExclusive(&g_dxgi_lock);
        return false;
    }

    if (FAILED(hr) || !res) {
        dxgi_slot_reset(slot);
        ReleaseSRWLockExclusive(&g_dxgi_lock);
        return false;
    }

    // Collect hardware dirty + move rects before releasing frame.
    uint32_t dirty_count = 0u;
    if (out_dirty && dirty_cap > 0u) {
        if (info.TotalMetadataBufferSize > 0u) {
            uint8_t *meta = (uint8_t *)malloc((size_t)info.TotalMetadataBufferSize);
            if (meta) {
                UINT move_bytes = info.TotalMetadataBufferSize;
                if (SUCCEEDED(IDXGIOutputDuplication_GetFrameMoveRects(slot->dupl, move_bytes, (DXGI_OUTDUPL_MOVE_RECT *)meta, &move_bytes))) {
                    UINT n_moves = move_bytes / (UINT)sizeof(DXGI_OUTDUPL_MOVE_RECT);
                    const DXGI_OUTDUPL_MOVE_RECT *moves = (const DXGI_OUTDUPL_MOVE_RECT *)meta;
                    for (UINT i = 0; i < n_moves; ++i) {
                        push_clipped_dirty(&moves[i].DestinationRect, rel_x, rel_y, width, height, out_dirty, dirty_cap, &dirty_count);
                    }
                }
                UINT dirty_bytes = info.TotalMetadataBufferSize;
                if (SUCCEEDED(IDXGIOutputDuplication_GetFrameDirtyRects(slot->dupl, dirty_bytes, (RECT *)meta, &dirty_bytes))) {
                    UINT n_dirty = dirty_bytes / (UINT)sizeof(RECT);
                    const RECT *rects = (const RECT *)meta;
                    for (UINT i = 0; i < n_dirty; ++i) {
                        push_clipped_dirty(&rects[i], rel_x, rel_y, width, height, out_dirty, dirty_cap, &dirty_count);
                    }
                }
                free(meta);
            }
        }
    }

    ID3D11Texture2D *tex = NULL;
    hr = IDXGIResource_QueryInterface(res, &IID_ID3D11Texture2D, (void **)&tex);
    IDXGIResource_Release(res);
    if (FAILED(hr) || !tex) {
        (void)IDXGIOutputDuplication_ReleaseFrame(slot->dupl);
        dxgi_slot_reset(slot);
        ReleaseSRWLockExclusive(&g_dxgi_lock);
        return false;
    }

    ID3D11DeviceContext_CopyResource(slot->ctx, (ID3D11Resource *)slot->staging, (ID3D11Resource *)tex);
    ID3D11Texture2D_Release(tex);

    D3D11_MAPPED_SUBRESOURCE mapped;
    memset(&mapped, 0, sizeof(mapped));
    hr = ID3D11DeviceContext_Map(slot->ctx, (ID3D11Resource *)slot->staging, 0u, D3D11_MAP_READ, 0u, &mapped);
    if (FAILED(hr) || !mapped.pData) {
        (void)IDXGIOutputDuplication_ReleaseFrame(slot->dupl);
        dxgi_slot_reset(slot);
        ReleaseSRWLockExclusive(&g_dxgi_lock);
        return false;
    }

    // Swizzle BGRA -> straight RGBA8 into slot->last_rgba.
    uint64_t dst_stride = (uint64_t)slot->mon_w * 4u;
    for (uint32_t row = 0; row < slot->mon_h; ++row) {
        const uint8_t *src = (const uint8_t *)mapped.pData + (uint64_t)row * (uint64_t)mapped.RowPitch;
        uint8_t *dst = slot->last_rgba + (uint64_t)row * dst_stride;
        for (uint32_t col = 0; col < slot->mon_w; ++col) {
            uint64_t off = (uint64_t)col * 4u;
            dst[off + 0u] = src[off + 2u]; // R
            dst[off + 1u] = src[off + 1u]; // G
            dst[off + 2u] = src[off + 0u]; // B
            dst[off + 3u] = 255u;          // A
        }
    }

    ID3D11DeviceContext_Unmap(slot->ctx, (ID3D11Resource *)slot->staging, 0u);
    (void)IDXGIOutputDuplication_ReleaseFrame(slot->dupl);
    slot->has_frame = true;

    crop_rgba_from_monitor(slot, rel_x, rel_y, width, height, out_rgba);
    if (out_dirty_count) *out_dirty_count = dirty_count;

    ReleaseSRWLockExclusive(&g_dxgi_lock);
    return true;
}
