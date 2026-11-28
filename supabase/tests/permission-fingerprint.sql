-- =====================================================================
-- 開発用と本番用で、データベースの形と権限が同じかを比べる(読み取りだけ)
--   使い方: 両方の Supabase の SQL Editor で、このファイルをそのまま実行し、
--           表示された行の「件数」と「要約値」を比べる。
--   店舗や商品などのデータは読まない。テーブルや権限の定義だけを調べる。
--   違う区分があるときは、いちばん下の select を、コメントにある1行に
--   置き換えて実行すると、その区分の中身を確認できる。
-- =====================================================================

with
api_roles(role_name) as (
  values ('anon'), ('authenticated'), ('service_role')
),
tables as (
  select c.oid, n.nspname || '.' || c.relname as table_name,
         c.relrowsecurity, c.relforcerowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private')
     and c.relkind in ('r', 'p', 'v', 'm', 'f')
),
table_columns as (
  select t.oid, t.table_name, a.attnum, a.attname, a.atttypid, a.atttypmod, a.attnotnull
    from tables t
    join pg_attribute a on a.attrelid = t.oid
   where a.attnum > 0 and not a.attisdropped
),
functions as (
  select p.oid, p.oid::regprocedure::text as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
),
items(section, item) as (
  select '01 テーブルと RLS',
         format('%s rls=%s force=%s', table_name, relrowsecurity, relforcerowsecurity)
    from tables

  union all
  select '02 列の定義',
         format('%s.%s %s notnull=%s default=%s', c.table_name, c.attname,
                format_type(c.atttypid, c.atttypmod), c.attnotnull,
                coalesce(pg_get_expr(d.adbin, d.adrelid), '-'))
    from table_columns c
    left join pg_attrdef d on d.adrelid = c.oid and d.adnum = c.attnum

  union all
  select '03 制約',
         format('%s %s', t.table_name, pg_get_constraintdef(k.oid))
    from tables t
    join pg_constraint k on k.conrelid = t.oid

  union all
  select '04 インデックス', i.indexdef
    from pg_indexes i
   where i.schemaname in ('public', 'private')

  union all
  select '05 テーブルの権限', format('%s %s %s', r.role_name, t.table_name, v.privilege)
    from tables t
   cross join api_roles r
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'),
                      ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as v(privilege)
   where has_table_privilege(r.role_name, t.oid, v.privilege)

  union all
  select '06 列の権限', format('%s %s.%s %s', r.role_name, c.table_name, c.attname, v.privilege)
    from table_columns c
   cross join api_roles r
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) as v(privilege)
   where has_column_privilege(r.role_name, c.oid, c.attnum, v.privilege)

  union all
  select '07 スキーマの権限', format('%s %s %s', r.role_name, n.nspname, v.privilege)
    from pg_namespace n
   cross join (select role_name from api_roles
               union all select 'supabase_auth_admin') r
   cross join (values ('USAGE'), ('CREATE')) as v(privilege)
   where n.nspname in ('public', 'private')
     and has_schema_privilege(r.role_name, n.oid, v.privilege)

  union all
  select '08 関数の定義', replace(pg_get_functiondef(f.oid), chr(13), '')
    from functions f

  union all
  select '09 関数の実行権限', format('%s %s', r.role_name, f.signature)
    from functions f
   cross join api_roles r
   where has_function_privilege(r.role_name, f.oid, 'EXECUTE')

  union all
  select '10 RLS ポリシー',
         format('%s.%s %s %s %s roles=%s using=%s check=%s', schemaname, tablename, policyname,
                permissive, cmd, roles::text,
                replace(coalesce(qual, '-'), chr(13), ''),
                replace(coalesce(with_check, '-'), chr(13), ''))
    from pg_policies
   where schemaname in ('public', 'private')

  union all
  -- auth.users に付けたトリガー(新規登録で profiles を作る)も含める
  select '11 トリガー', format('%s enabled=%s', pg_get_triggerdef(g.oid), g.tgenabled)
    from pg_trigger g
    join pg_proc p on p.oid = g.tgfoid
    join pg_namespace pn on pn.oid = p.pronamespace
   where not g.tgisinternal
     and pn.nspname in ('public', 'private')
)
select section as "区分",
       count(*) as "件数",
       md5(string_agg(item, E'\n' order by item collate "C")) as "要約値"
  from items
 group by section
 order by section;
-- 中身を確認するとき: select item from items where section = '05 テーブルの権限' order by item collate "C";
