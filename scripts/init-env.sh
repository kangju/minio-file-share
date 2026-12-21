#!/bin/sh
set -eu
repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
target_dir=${1:-$repo_dir}
if [ ! -d "$target_dir" ]; then printf '%s\n' "Target directory does not exist: $target_dir" >&2; exit 1; fi
output=$target_dir/.env
tmp=$target_dir/.env.tmp.$$
if [ -e "$output" ]; then printf '%s\n' '.env already exists; refusing to overwrite it' >&2; exit 1; fi
umask 077
cleanup() { rm -f "$tmp"; }
trap cleanup EXIT HUP INT TERM
access=$(openssl rand -hex 16) || { printf '%s\n' 'Failed to generate access key' >&2; exit 1; }
secret=$(openssl rand -hex 32) || { unset access; printf '%s\n' 'Failed to generate secret key' >&2; exit 1; }
awk -v access="$access" -v secret="$secret" 'BEGIN { FS=OFS="=" } /^MINIO_ACCESS_KEY=/ {$2=access} /^MINIO_SECRET_KEY=/ {$2=secret} { print }' "$repo_dir/.env.example" > "$tmp"
unset access secret
if [ -e "$output" ]; then printf '%s\n' '.env already exists; refusing to overwrite it' >&2; exit 1; fi
mv "$tmp" "$output"
trap - EXIT HUP INT TERM
