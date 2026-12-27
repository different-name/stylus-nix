{ lib, jsonFormat }:
let
  inherit (lib) mkOption types;
in
{
  options = {
    styles = mkOption {
      type = types.attrsOf (
        types.submodule {
          freeformType = jsonFormat.type;
          options = {
            source = mkOption {
              type = types.path;
              example = lib.literalExpression "./github.user.less";
              description = "The usercss file of the style.";
            };

            variables = mkOption {
              type = types.attrsOf jsonFormat.type;
              default = { };
              example = {
                accentColor = "pink";
                roundCorners = false;
              };
              description = ''
                Values for the variables the style declares with `@var`.
                Variables left out keep the default of the style.
              '';
            };
          };
        }
      );
      default = { };
      example = lib.literalExpression ''
        {
          github = {
            source = ./github.user.less;
            variables.accentColor = "pink";
            exclusions = [ "*://gist.github.com/*" ];
          };
        }
      '';
      description = ''
        Styles to load in Stylus. They replace all styles in the profile, and
        changes made to styles in the Stylus interface are lost on the next
        activation.

        Besides the options below, a style accepts:

        - `enabled`: whether the style is turned on
        - `inclusions`: URL patterns to apply the style on as well
        - `exclusions`: URL patterns to never apply the style on
        - `overrideSites`: whether to apply the style on `inclusions` only
      '';
    };

    imports = mkOption {
      type = types.attrsOf types.path;
      default = { };
      example = lib.literalExpression ''
        {
          "https://example.org/lib.less" = ./lib.less;
        }
      '';
      description = ''
        Files to use for the URLs that Less styles `@import`. The styles are
        built without network access.
      '';
    };
  };
}
