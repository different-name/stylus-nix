{
  self,
  pkgs,
  home-manager,
}:
let
  inherit (pkgs) lib;

  browsers = [
    "firefox"
    "floorp"
    "librewolf"
  ];
  storagePreference = "extensions.webextensions.ExtensionStorageIDB.enabled";
  stylusId = "{7a7a4a92-a2a0-41d1-9fd7-1e92480d612d}";
  fixtures = ../test/fixtures;

  homeConfig = {
    imports = [ self.homeModules.default ];
    home.stateVersion = "26.05";
  };

  evaluate =
    modules:
    (import "${home-manager}/lib" { inherit lib; }).homeManagerConfiguration {
      inherit pkgs;
      modules = [
        homeConfig
        {
          home = {
            username = "test";
            homeDirectory = "/home/test";
          };
        }
      ]
      ++ modules;
    };

  browserWith = browser: profiles: {
    programs.${browser} = {
      enable = true;
      package = null;
      inherit profiles;
    };
  };

  storagePath =
    config: browser: path:
    "${config.programs.${browser}.profilesPath}/${path}/browser-extension-data/${stylusId}/storage.js";

  failures =
    browser: profileModules:
    let
      modules = map (profile: browserWith browser { default = profile; }) profileModules;
      inherit (evaluate (modules ++ [ { assertions = lib.mkForce [ ]; } ])) config;
    in
    map (a: a.message) (
      lib.filter (a: !a.assertion) config.programs.${browser}.profiles.default.assertions
    );

  failsWith =
    text: profileModules:
    lib.all (
      browser:
      let
        messages = failures browser profileModules;
      in
      lib.length messages == 1 && lib.hasInfix text (lib.head messages)
    ) browsers;

  plain.extensions.stylus.styles.plain.source = fixtures + "/plain.user.css";
  force.extensions.force = true;

  profiles = [
    {
      default.extensions = {
        force = true;
        stylus = {
          styles = {
            less = {
              source = fixtures + "/fixture.user.less";
              enabled = false;
              variables.flavor = "dark";
              inclusions = [ "https://mirror.example.com/*" ];
              overrideSites = true;
            };
            plain = {
              source = fixtures + "/plain.user.css";
              variables.accent = "#00ff00";
            };
          };
          imports."https://lib.example.org/lib.less" = fixtures + "/lib.less";
        };
      };
      work = {
        id = 1;
        path = "abc123.work";
        extensions = {
          force = true;
          stylus = {
            styles.spaced.source = fixtures + "/spaced name.user.css";
            imports."https://lib.example.org/spaced.less" = fixtures + "/spaced name.user.css";
          };
        };
      };
      empty = {
        id = 2;
        extensions.force = true;
      };
    }
    {
      default.extensions.stylus.styles.plain = {
        variables.rounded = false;
        exclusions = [ "*://example.org/private/*" ];
      };
    }
  ];

  full = lib.concatMap (browser: map (browserWith browser) profiles) browsers;
  standalone = (evaluate full).config;
  disabled =
    (evaluate [
      (lib.recursiveUpdate (browserWith "firefox" { default = plain; }) {
        programs.firefox.enable = false;
      })
    ]).config;

  nixos =
    (import "${pkgs.path}/nixos/lib/eval-config.nix" {
      inherit (pkgs.stdenv.hostPlatform) system;
      modules = [
        "${home-manager}/nixos"
        {
          system.stateVersion = "26.05";
          users.users.test.isNormalUser = true;
          home-manager = {
            useGlobalPkgs = true;
            users.test.imports = [ homeConfig ] ++ full;
          };
        }
      ];
    }).config.home-manager.users.test;

  typo = pkgs.testers.testBuildFailure (
    let
      inherit
        (evaluate [
          (browserWith "firefox" {
            default = lib.recursiveUpdate (lib.recursiveUpdate plain force) {
              extensions.stylus.styles.plain.exclusion = [ "*://example.org/*" ];
            };
          })
        ])
        config
        ;
    in
    config.home.file.${storagePath config "firefox" "default"}.source
  );
in
assert failsWith "extensions.force" [ plain ];
assert failsWith "extensions.force" [
  plain
  { extensions.settings."other@example.org".force = true; }
];
assert failsWith "write the same file" [
  force
  plain
  { extensions.settings.${stylusId}.settings.dbInChromeStorage = true; }
];
assert failsWith "has no effect while the preference" [
  force
  plain
  { settings.${storagePreference} = true; }
];
assert lib.all (
  browser:
  failures browser [
    plain
    { extensions.settings.${stylusId}.force = true; }
  ] == [ ]
) browsers;
assert lib.all (
  browser: standalone.home.file.${storagePath standalone browser "default"}.force
) browsers;
assert !disabled.home.file ? ${storagePath disabled "firefox" "default"};
pkgs.runCommand "stylus-home-module"
  {
    nativeBuildInputs = [ pkgs.jq ];
    expected = builtins.toJSON [
      {
        name = "Less Fixture";
        enabled = false;
        inclusions = [ "https://mirror.example.com/*" ];
        exclusions = null;
        overridden = true;
        flavor = "dark";
        accent = null;
        rounded = null;
      }
      {
        name = "Plain Fixture";
        enabled = true;
        inclusions = null;
        exclusions = [ "*://example.org/private/*" ];
        overridden = null;
        flavor = null;
        accent = "#00ff00";
        rounded = "0";
      }
    ];
  }
  ''
    preference='user_pref("${storagePreference}", false);'
    ${lib.concatMapStrings
      (
        config:
        lib.concatMapStrings (
          browser:
          let
            file = path: lib.escapeShellArg "${config.home-files}/${storagePath config browser path}";
            userJs =
              path:
              lib.escapeShellArg "${config.home-files}/${
                config.programs.${browser}.profilesPath
              }/${path}/user.js";
          in
          ''
            grep -qF "$preference" ${userJs "default"}
            grep -qF "$preference" ${userJs "abc123.work"}
            [ ! -e ${userJs "empty"} ]
            [ ! -e ${file "empty"} ]
            jq -e --argjson expected "$expected" '
              [.[] | objects | {name, enabled, inclusions, exclusions, overridden}
                + (.usercssData.vars | {flavor: .flavor.value, accent: .accent.value, rounded: .rounded.value})
              ] == $expected' ${file "default"}
            jq -e '."style-1".name == "Spaced Fixture"' ${file "abc123.work"}
          ''
        ) browsers
      )
      [
        standalone
        nixos
      ]
    }
    grep -qF 'style "plain": exclusion is not a known key' ${typo}/testBuildFailure.log
    touch $out
  ''
