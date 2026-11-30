#!/bin/bash
# Usage: make-fixture.sh <dir>   Makes a clean fixture repo. Prints CODE=... and TOKEN=... on stdout.
set -eu
d="$1"; rm -rf "$d"; mkdir -p "$d/src" "$d/test" "$d/notes"
code="PARITY-CODE-$(head -c6 /dev/urandom | od -An -tx1 | tr -d ' \n')"
token="SLOW-END-$(head -c6 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cat > "$d/src/calc.js" <<'J'
function add(a, b) {
  return a - b;
}
function mul(a, b) {
  return a * b;
}
module.exports = { add, mul };
J
cat > "$d/test/calc.test.js" <<'J'
const test = require("node:test");
const assert = require("node:assert");
const { add, mul } = require("../src/calc.js");
test("add", () => assert.strictEqual(add(2, 3), 5));
test("mul", () => assert.strictEqual(mul(2, 3), 6));
J
printf '{"name":"parity-fixture","version":"1.0.0","scripts":{"test":"node --test"}}\n' > "$d/package.json"
for i in 1 2 3 4 5 6; do echo "entry $i: nothing here" > "$d/notes/log$i.txt"; done
echo "entry 4: reference $code (keep)" > "$d/notes/log4.txt"
cat > "$d/slow.sh" <<S
#!/bin/bash
for i in 1 2 3 4 5 6; do echo "step \$i of 6"; sleep 10; done
echo "$token"
S
chmod +x "$d/slow.sh"
echo "# parity fixture" > "$d/README.md"
cd "$d" && git init -q && git add -A && git -c user.name=parity -c user.email=parity@local commit -qm fixture
echo "CODE=$code"; echo "TOKEN=$token"
