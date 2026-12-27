{ lib, pkgs, ... }@args:
let
  browsers = [
    "firefox"
    "floorp"
    "librewolf"
  ];

  stylusId = "{7a7a4a92-a2a0-41d1-9fd7-1e92480d612d}";
  storagePreference = "extensions.webextensions.ExtensionStorageIDB.enabled";
  hasStyles = profile: profile.extensions.stylus.styles != { };

  stylus-build = pkgs.callPackage ../pkgs/stylus-build.nix { };
  jsonFormat = pkgs.formats.json { };

  # a path literal with a space in its name is not a valid store path
  storePath =
    file:
    if lib.isPath file then
      builtins.path {
        path = file;
        name = lib.strings.sanitizeDerivationName (baseNameOf file);
      }
    else
      file;

  mkStorage =
    { styles, imports }:
    pkgs.runCommand "stylus-storage.js"
      {
        nativeBuildInputs = [ stylus-build ];
        stylesFile = jsonFormat.generate "stylus-styles.json" {
          imports = lib.mapAttrs (_: storePath) imports;
          styles = lib.mapAttrsToList (
            name: style: { inherit name; } // style // { source = storePath style.source; }
          ) styles;
        };
      }
      ''
        stylus-build --output "$out" "$stylesFile"
      '';

  profileModule =
    browser:
    { config, name, ... }:
    let
      option =
        path:
        lib.showOption (
          [
            "programs"
            browser
            "profiles"
            name
            "extensions"
          ]
          ++ path
        );
      stylusSettings = config.extensions.settings.${stylusId} or null;
    in
    {
      options.extensions.stylus = lib.mkOption {
        type = lib.types.submodule (import ./stylus.nix { inherit lib jsonFormat; });
        default = { };
        description = ''
          Declarative styles for the Stylus extension, which has to be
          installed separately, for example with
          {option}`${option [ "packages" ]}`.

          Setting styles turns off the preference
          `${storagePreference}`
          for the whole profile, so every extension starts without the data it
          saved with `storage.local`. Enable {option}`${option [ "force" ]}`
          to acknowledge this.
        '';
      };

      config = lib.mkIf (hasStyles config) {
        settings.${storagePreference} = lib.mkDefault false;

        assertions = [
          {
            assertion = config.extensions.force || (stylusSettings.force or false);
            message = ''
              Using '${option [ "stylus" ]}' will override all previous Stylus
              styles, and every extension in the profile will start without
              the data it saved with storage.local. Enable either
              '${option [ "force" ]}' or
              '${
                option [
                  "settings"
                  stylusId
                  "force"
                ]
              }'
              to acknowledge this.
            '';
          }
          {
            assertion = config.settings.${storagePreference} == false;
            message = ''
              '${option [ "stylus" ]}' has no effect while the preference
              '${storagePreference}' is true.
              Remove it from the settings of the profile.
            '';
          }
          {
            assertion = (stylusSettings.settings or { }) == { };
            message = ''
              '${option [ "stylus" ]}' and
              '${
                option [
                  "settings"
                  stylusId
                  "settings"
                ]
              }'
              write the same file. Use only one of them.
            '';
          }
        ];
      };
    };

  storageFiles =
    browser:
    let
      cfg = args.config.programs.${browser};
    in
    lib.mkIf cfg.enable (
      lib.mapAttrs' (
        _: profile:
        lib.nameValuePair
          "${cfg.profilesPath}/${profile.path}/browser-extension-data/${stylusId}/storage.js"
          {
            source = mkStorage profile.extensions.stylus;
            force = true;
          }
      ) (lib.filterAttrs (_: hasStyles) cfg.profiles)
    );
in
{
  options.programs = lib.genAttrs browsers (browser: {
    profiles = lib.mkOption {
      type = lib.types.attrsOf (lib.types.submodule (profileModule browser));
    };
  });

  config.home.file = lib.mkMerge (map storageFiles browsers);
}
