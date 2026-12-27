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
    rev = "e60d1fc2afd0f8e28598f06f6df9c8458fbbfbe5";
    hash = "sha256-3FhCJxEhr54lxtXDyuUrroWrOVl0aHGypta1vmxIHxs=";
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
    find ${userstyles}/lib -name '*.less' -printf '%P\n' \
      | jq -Rn --arg lib "${userstyles}/lib" \
        '[inputs | {key: "https://userstyles.catppuccin.com/lib/\(.)", value: "\($lib)/\(.)"}] | from_entries' > imports.json
    for f in ${userstyles}/styles/*/catppuccin.user.*; do
      jq -n --arg f "$f" '{name: ($f | split("/")[-2]), source: $f}'
    done | jq -s --slurpfile imports imports.json '{styles: ., imports: $imports[0]}' > config.json
    stylus-build -o storage.json config.json
    total=$(jq '.styles | length' config.json)
    built=$(jq '[keys[] | select(startswith("style-"))] | length' storage.json)
    echo "built $built of $total styles"
    [ "$total" -gt 100 ]
    [ "$built" = "$total" ]
    touch $out
  ''
