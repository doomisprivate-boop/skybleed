{
  description = "skybleed: Blood-native verified desktop execution layer over argos and Liquid d1.3";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    blood-nix.url = "github:sakompella/blood.nix";
    blood-nix.inputs.blood-nightly.url = "github:anomalyco/blood/v0.0.23";
  };

  nixConfig = {
    extra-substituters = [ "https://sakompella.cachix.org" ];
    extra-trusted-public-keys = [
      "sakompella.cachix.org-1:OjPugcb7pcTP4SjrmPXLV1TdP8v6XvoetfHnigyDtiA="
    ];
  };

  outputs =
    {
      self,
      nixpkgs,
      blood-nix,
      ...
    }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      blood = blood-nix.packages.${system}.blood-nightly;
    in
    {
      devShells.${system}.default = pkgs.mkShellNoCC {
        hardeningDisable = [ "fortify" ];
        packages = [
          blood
          pkgs.clang
        ];
      };
    };
}
