{
  lib,
  stdenvNoCC,
  fetchurl,
  makeWrapper,
  nodejs,
}:
let
  stylus = fetchurl {
    url = "https://addons.mozilla.org/firefox/downloads/file/5142667/styl_us-2.4.17.xpi";
    hash = "sha256-bqIPhqIBXj56Y54tuxO8DWNGH9/bgNcTjD+OiSTk+xw=";
  };
in
stdenvNoCC.mkDerivation {
  pname = "stylus-build";
  inherit (lib.importJSON ../package.json) version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../package.json
      ../src
      ../test
    ];
  };

  nativeBuildInputs = [ makeWrapper ];

  doCheck = true;
  nativeCheckInputs = [ nodejs ];

  checkPhase = ''
    runHook preCheck
    STYLUS_BUILD_EXTENSION=${stylus} node --test
    runHook postCheck
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p "$out/lib/stylus-build"
    cp -r package.json src "$out/lib/stylus-build/"
    makeWrapper ${lib.getExe nodejs} "$out/bin/stylus-build" \
      --add-flags "$out/lib/stylus-build/src/cli.js" \
      --set-default STYLUS_BUILD_EXTENSION ${stylus}
    runHook postInstall
  '';

  passthru = { inherit stylus; };

  meta = {
    description = "Compile usercss styles into a Firefox storage.js for Stylus, using Stylus's own compiler";
    homepage = "https://github.com/different-name/stylus-build";
    license = lib.licenses.gpl3Plus;
    mainProgram = "stylus-build";
    platforms = lib.platforms.all;
  };
}
