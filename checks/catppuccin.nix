{
  runCommand,
  fetchFromGitHub,
  jq,
  stylus-build,
}:
let
  userstyles = fetchFromGitHub {
    owner = "catppuccin";
    repo = "userstyles";
    rev = "b11ebae921abddde23e56603e059199ef06bd1f8";
    hash = "sha256-55unWTjA0f9B8R5uGMJAp6fcAs/CEOXSaMnZld7+sZs=";
  };
in
runCommand "stylus-build-catppuccin"
  {
    nativeBuildInputs = [
      stylus-build
      jq
    ];
  }
  ''
    for f in ${userstyles}/styles/*/catppuccin.user.*; do
      jq -n --arg f "$f" '{name: ($f | split("/")[-2]), source: $f}'
    done | jq -s --arg lib "${userstyles}/lib/std/v1.less" \
      '{styles: ., imports: {"https://userstyles.catppuccin.com/lib/std/v1.less": $lib}}' > config.json
    stylus-build -o storage.json config.json
    total=$(jq '.styles | length' config.json)
    built=$(jq '[keys[] | select(startswith("style-"))] | length' storage.json)
    echo "built $built of $total styles"
    [ "$total" -gt 100 ] && [ "$built" = "$total" ]
    touch $out
  ''
