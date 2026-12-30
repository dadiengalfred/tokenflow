set -eu
rev=59a6c8d9d0e46db58bc2e3cdbbd2332fbf3756b1
mkdir -p .review evidence
if [ ! -d vendor ]; then
 d=$(mktemp -d .review/mpp.XXXXXX)
 git init -q "$d"
 git -C "$d" fetch --depth 1 https://github.com/stellar/stellar-mpp-sdk.git "$rev"
 mkdir "$d/source"
 git -C "$d" archive "$rev" sdk/src tsconfig.json package.json ':!*.test.ts' ':!*.test-helpers.ts' ':!sdk/src/channel/integration' > "$d/source.tar"
 tar xf "$d/source.tar" -C "$d/source"
 node -e 'const fs=require("node:fs"),p=process.argv[1],s=fs.readFileSync(p,"utf8");if(!s.includes("\nasync function buildClose("))throw Error();fs.writeFileSync(p,s.replace("\nasync function buildClose(","\nexport async function buildClose("))' "$d/source/sdk/src/channel/server/Channel.ts"
 mv "$d/source" vendor
fi
shasum -a 256 -c vendor.sha256 >/dev/null
npm ci --ignore-scripts
npm run build
npm run check
npm test
