#!/bin/sh
# Run once in an offline, mode-0700 issuer parent. Never mount it into a service.
# Outputs only role-specific TLS keys, plus an independent envelope authority
# and sender signing identity. No system trust store or SSH keys are involved.
set -eu
umask 077
test "$#" = 2
case "$2" in
  drill) days=1 ;;
  release) days=90 ;;
  *) exit 2 ;;
esac
mkdir -m 700 "$1"
cd "$1"
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -x509 -days 400 -sha256 \
  -subj '/CN=Next 284 private authority' -keyout ca.key -out ca.crt \
  -addext 'basicConstraints=critical,CA:true,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign'
openssl genpkey -algorithm ED25519 -out authority.key
openssl pkey -in authority.key -pubout -out authority.pub
for role in receiver public personal; do
  mkdir -m 700 "$role"
  cp ca.crt authority.pub "$role/"
  usage=clientAuth
  name="edge-$role.invalid"
  if test "$role" = receiver; then usage=serverAuth; fi
  openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -sha256 \
    -subj "/CN=$name" -keyout "$role/tls.key" -out "$role.csr"
  printf 'basicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nsubjectAltName=DNS:%s\nextendedKeyUsage=%s\n' "$name" "$usage" >"$role.ext"
  openssl x509 -req -in "$role.csr" -CA ca.crt -CAkey ca.key -set_serial "0x$(openssl rand -hex 16)" \
    -days "$days" -sha256 -extfile "$role.ext" -out "$role/tls.crt"
  openssl verify -CAfile ca.crt "$role/tls.crt"
done
openssl genpkey -algorithm ED25519 -out public/sender.key
openssl pkey -in public/sender.key -pubout -out receiver/sender.pub
openssl rand -out public/cache.key 32
openssl rand -out public/seed.key 32
cp public/seed.key receiver/seed.key
chmod 0400 ca.key authority.key public/* receiver/* personal/*
