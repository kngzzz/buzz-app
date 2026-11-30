#!/bin/bash
set -eu
umask 077
D=$HOME/.local-buzz-tls
[[ ! -e "$D" && ! -e /usr/local/share/ca-certificates/buzz-local-test.crt ]] || { echo 'Test TLS setup exists: refusing to replace it.' >&2; exit 1; }
mkdir "$D"; cd "$D"
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 2 -subj /CN=Buzz-test-CA -addext basicConstraints=critical,CA:TRUE >/dev/null 2>&1
openssl req -new -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj /CN=localhost >/dev/null 2>&1
printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > localhost.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 2 -extfile localhost.ext >/dev/null 2>&1
sudo install -m644 ca.crt /usr/local/share/ca-certificates/buzz-local-test.crt; sudo update-ca-certificates >/dev/null 2>&1
exec python3 - <<'PY'
import asyncio,ssl
async def pipe(r,w):
 try:
  while data:=await r.read(65536): w.write(data); await w.drain()
 except (ConnectionError,ssl.SSLError): pass
 finally: w.close()
async def serve(r,w):
 try:
  r2,w2=await asyncio.open_connection('127.0.0.1',3000); await asyncio.gather(pipe(r,w2),pipe(r2,w))
 except ConnectionError: w.close()
async def main():
 ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain('server.crt','server.key'); servers=[await asyncio.start_server(serve,h,3443,ssl=ctx) for h in ['127.0.0.1','::1']]; await asyncio.gather(*(s.serve_forever() for s in servers))
asyncio.run(main())
PY
