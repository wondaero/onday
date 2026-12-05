#!/usr/bin/env bash
# 마이그레이션 + RLS 스모크 테스트 (Supabase 없이 일반 Postgres 16에서).
# auth 스키마·역할은 supabase_stub.sql이 흉내 낸다. 실제 Supabase와 100% 같지는 않으므로
# 최종 확인은 `supabase start` 로컬 스택이나 스테이징 프로젝트에서 한다.
# 사용: PGHOST=/tmp PGPORT=5432 PGUSER=postgres ./supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=onday_rls_test
psql -q -c "drop database if exists $DB" -c "create database $DB"
psql -q -d $DB -v ON_ERROR_STOP=1 -f tests/supabase_stub.sql
for f in migrations/*.sql; do psql -q -d $DB -v ON_ERROR_STOP=1 -f "$f"; done
psql -q -d $DB -f tests/rls_smoke.sql
