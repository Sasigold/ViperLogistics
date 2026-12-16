#!/usr/bin/env bash
# Applies every migration to a throwaway PostgreSQL cluster and runs the
# privilege-escalation suite against it. No Supabase project is touched.
#
#   ./supabase/tests/run.sh
#
# Needs a local postgres (`postgresql-16` or newer). The cluster lives under
# /var/tmp/vlpg and is recreated on every run.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
BASE=/var/tmp/vlpg
PORT=${VL_TEST_PORT:-55432}
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
[ -n "$PGBIN" ] && export PATH="$PGBIN:$PATH"

PSQL="psql -h /var/tmp -p $PORT -U postgres -q"

if ! $PSQL -d postgres -tAc 'select 1' >/dev/null 2>&1; then
  echo "== starting a scratch cluster on port $PORT =="
  rm -rf "$BASE"
  mkdir -p "$BASE/pgdata"
  # postgres refuses to run as root, so the cluster is owned by the postgres user
  chown -R postgres:postgres "$BASE"
  chmod 700 "$BASE/pgdata"
  su postgres -c "PATH=$PGBIN:\$PATH initdb -D $BASE/pgdata -U postgres --auth=trust" >/dev/null
  su postgres -c "PATH=$PGBIN:\$PATH pg_ctl -D $BASE/pgdata -o '-k /var/tmp -p $PORT -c listen_addresses=' -l $BASE/log start" >/dev/null
  sleep 2
fi

$PSQL -v ON_ERROR_STOP=1 -d postgres -c 'drop database if exists vl;' -c 'create database vl;' >/dev/null
$PSQL -v ON_ERROR_STOP=1 -d vl -f "$HERE/00_bootstrap.sql" >/dev/null
$PSQL -d vl -c 'create publication supabase_realtime;' >/dev/null 2>&1 || true

echo "== migrations =="
for f in "$ROOT"/supabase/migrations/*.sql; do
  if ! $PSQL -v ON_ERROR_STOP=1 -d vl -f "$f" >/tmp/vl-mig.log 2>&1; then
    echo "FAILED: $(basename "$f")"; tail -10 /tmp/vl-mig.log; exit 1
  fi
done
echo "all $(ls "$ROOT"/supabase/migrations/*.sql | wc -l) migrations applied"

# ההרשאות כפי שהמיגרציות השאירו אותן, *לפני* ש-01_seed מעניק ל-authenticated
# הרצה על כל פונקציה ב-public וב-app. ‏82 (מסך הקיר, 0202) קוראת ממנה.
$PSQL -v ON_ERROR_STOP=1 -d vl >/dev/null <<'SQL'
create schema t_pre_seed;
create table t_pre_seed.function_acl as
select n.nspname as schema, p.proname as name,
       pg_get_function_identity_arguments(p.oid) as args,
       has_function_privilege('anon', p.oid, 'execute')          as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
       has_function_privilege('service_role', p.oid, 'execute')  as service_role
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public', 'app');
SQL

$PSQL -v ON_ERROR_STOP=1 -d vl -f "$HERE/01_seed.sql" >/dev/null

echo
echo "== privilege-escalation suite =="
OUT=$($PSQL -d vl -f "$HERE/02_escalation.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT"

echo
echo "== pricing suite =="
# 03 seeds rows of its own and must run after 02, which asserts on row counts.
OUT2=$($PSQL -d vl -f "$HERE/03_pricing.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT2"
OUT="$OUT
$OUT2"

echo
echo "== attendance suite =="
# 04 seeds its own people and tasks, and must run last: it moves task dates
# around to exercise the clock's "too early" branch.
OUT3=$($PSQL -d vl -f "$HERE/04_attendance.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT3"
OUT="$OUT
$OUT3"

echo
echo "== dashboard suite =="
# 05 runs last and reads what the earlier suites created: the payroll
# neutrality check compares the report against the function it now sits on,
# and needs attendance rows to exist for that comparison to mean anything.
OUT4=$($PSQL -d vl -f "$HERE/05_dashboard.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT4"
OUT="$OUT
$OUT4"

echo
echo "== report builder suite =="
# 06 runs after 05 and reads everything the earlier suites created: the margin
# neutrality check compares the engine against dashboard_sections, and needs
# priced tasks and approved attendance for that comparison to mean anything.
# It also grants and revokes keys on f1, so nothing after it may assume f1's
# permissions are untouched.
OUT5=$($PSQL -d vl -f "$HERE/06_report_builder.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT5"
OUT="$OUT
$OUT5"

echo
echo "== notifications suite =="
# 07 runs last: it switches notifications.email and notifications.push on, and
# any earlier suite that counts delivery rows would see a different picture.
# It puts both back to off at the end.
OUT6=$($PSQL -d vl -f "$HERE/07_notifications.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT6"
OUT="$OUT
$OUT6"

echo
echo "== events import suite =="
# 08 מקימה לקוח ואנשי צוות משלה ומייבאת אירועים חדשים, ולכן היא רצה אחרי כל
# מי שסופר שורות. היא אינה נשענת על ההרשאות של f1, ש-06 מזיזה.
OUT7=$($PSQL -d vl -f "$HERE/08_import_tasks.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT7"
OUT="$OUT
$OUT7"

echo
echo "== reports page suite =="
# 09 משחק במענקים האישיים של f3 ומחזיר אותם בסופו; הוא רץ אחרון כדי שאף
# בדיקה אחרת לא תראה את f3 באמצע התחפושת.
OUT8=$($PSQL -d vl -f "$HERE/09_reports_page.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT8"
OUT="$OUT
$OUT8"

echo
echo "== task status lifecycle suite =="
# 10 מקימה לקוח, אירוע ואנשים משל עצמה ואינה נשענת על אף חבילה קודמת — 02
# הופכת את f2 לאדמין ו-06 מזיזה מפתחות על f1. היא רצה אחרונה כי היא סופרת
# את קטלוג הסטטוסים כולו, ומשימה שחבילה אחרת תיצור אחריה לא תשנה את הספירה.
OUT9=$($PSQL -d vl -f "$HERE/10_task_status.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT9"
OUT="$OUT
$OUT9"

echo
echo "== default permissions suite =="
# 11 מקימה לקוח, קבלן, אירוע ומשימות משל עצמה ואינה נשענת על אף חבילה קודמת.
# היא רצה אחרונה כי היא מזריעה משימות "משובצות" ואנשי צוות נוספים, ואינה
# מנקה אחריה — כל מי שסופר שורות חייב לרוץ לפניה.
OUT10=$($PSQL -d vl -f "$HERE/11_default_permissions.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT10"
OUT="$OUT
$OUT10"

echo
echo "== income & receipts suite =="
# 12 מקימה לקוח, אירוע ואנשים משלה, והאירוע שלה יושב ב-current_date+210 כדי
# שטווחי הסקשנים שלה לא יתפסו משימות של חבילות אחרות. היא משנה את חלוקת
# הלקוח שלה בלבד ואינה נוגעת ב-f1/f2/f3.
OUT11=$($PSQL -d vl -f "$HERE/12_income_receipts.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT11"
OUT="$OUT
$OUT11"

echo
echo "== task P&L suite =="
# 13 מקימה לקוח, קבלן, אירוע, משימות, עובדים ומשמרות משל עצמה, והן יושבות
# ביום שני שבשבוע current_date+240 כדי ששיעור יום המנוחה לא ייגע במספרים
# ושחבילה אחרת לא תזלוג לטווח. היא רצה אחרונה כי היא סופרת שורות וסכומים
# בטווח שלה, ומוסיפה משימות ומשמרות שאינן מנוקות.
OUT12=$($PSQL -d vl -f "$HERE/13_task_pnl.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT12"
OUT="$OUT
$OUT12"

echo
echo "== contractor shell suite =="
# 14 מקימה שני קבלנים, לקוח, אירוע ומשימות משל עצמה. היא רצה אחרונה כי היא
# מוסיפה שורות סגל ושיבוצים שאינם מנוקים, ובודקת ספירות בהיקף שלה בלבד.
OUT13=$($PSQL -d vl -f "$HERE/14_contractor_shell.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT13"
OUT="$OUT
$OUT13"

echo
echo "== customer spend / dual hat / clock error codes =="
# 15 מקימה לקוח, קבלן, אירוע ומשימה משל עצמה, ובודקת בעיקר *היעדר* מפתחות
# אצל הלקוח. היא רצה אחרונה כי היא מוסיפה שיבוץ ותמחור שאינם מנוקים.
OUT14=$($PSQL -d vl -f "$HERE/15_customer_spend_and_dual_hat.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT14"
OUT="$OUT
$OUT14"

echo
echo "== event specs suite =="
# 16 מקימה לקוח, אירוע ושלושה פרופילים משלה ואינה נשענת על אף חבילה קודמת. היא
# רצה אחרונה כי היא סופרת פוליסות על storage.objects ואת שורות היומן של האירוע
# שלה, ומשאירה אחריה גרסאות מפרט שאינן מנוקות.
OUT15=$($PSQL -d vl -f "$HERE/16_event_specs.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT15"
OUT="$OUT
$OUT15"

echo
echo "== field worker suite =="
# 17 מקימה לקוח, מחסן, אירוע, שני פרופילים ושתי משימות משלה ואינה נשענת על אף
# חבילה קודמת. היא רצה אחרונה כי היא מוסיפה משימות ושיבוצים שאינם מנוקים,
# והמשמרות שלה יושבות ב-current_date+320 כדי שלא ייתפסו בטווח של אף חבילה.
OUT16=$($PSQL -d vl -f "$HERE/17_worker_view.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT16"
OUT="$OUT
$OUT16"

echo
echo "== team scope suite =="
# 18 מקימה לקוח, אירוע, ארבעה פרופילים ושלוש משימות משלה ואינה נשענת על אף
# חבילה קודמת. היא רצה אחרונה כי היא סופרת את משימות האירוע שלה, ומשאירה
# אחריה משימות ושיבוצים שאינם מנוקים. האירוע יושב ב-current_date+330.
OUT17=$($PSQL -d vl -f "$HERE/18_team_scope.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT17"
OUT="$OUT
$OUT17"

echo
echo "== fleet suite =="
# 19 מקימה משאית, שני רכבים וחמישה פרופילים משלה ואינה נשענת על אף חבילה
# קודמת. היא רצה אחרונה כי היא סופרת פוליסות על storage.objects, כותבת
# התראות, ומשאירה אחריה רכבים ומסמכים שאינם מנוקים. תאריכי הפקיעה שלה
# נגזרים מ-current_date, כי כל הבדיקה היא על היחס ליום הנוכחי.
OUT18=$($PSQL -d vl -f "$HERE/19_vehicles.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT18"
OUT="$OUT
$OUT18"

echo
echo "== realtime sync suite =="
# 20 מקימה לקוח, קבלן, אירוע ושישה פרופילים משלה ואינה נשענת על אף חבילה
# קודמת. היא מרוקנת את realtime.messages בין תרחישים — אף חבילה אחרת אינה
# קוראת את הטבלה — והאירוע שלה יושב ב-current_date+340, מעבר לכל טווח אחר.
OUT19=$($PSQL -d vl -f "$HERE/20_realtime_sync.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT19"
OUT="$OUT
$OUT19"

echo
echo "== event signature suite =="
# 21 מקימה לקוח, אירוע ושש דמויות משלה ואינה נשענת על אף חבילה קודמת. היא רצה
# אחרונה כי היא מזריעה משימות, שיבוצים וחתימות שאינם מנוקים, וסופרת את שורות
# היומן של האירוע שלה. האירוע יושב ב-current_date+350, מעבר לכל טווח אחר.
OUT20=$($PSQL -d vl -f "$HERE/21_event_signature.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT20"
OUT="$OUT
$OUT20"

echo
echo "== contractor hats & penalties suite =="
# 22 מקימה קבלן, לקוח, אירוע, משימות ושלוש דמויות משלה ואינה נשענת על אף חבילה
# קודמת. היא רצה אחרונה כי היא מזריעה שיבוצים ותמחור שאינם מנוקים, והאירוע שלה
# יושב ב-current_date+360, מעבר לכל טווח אחר.
OUT21=$($PSQL -d vl -f "$HERE/22_contractor_hats_and_penalties.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT21"
OUT="$OUT
$OUT21"

echo
echo "== customer board & approval suite =="
# 23 מקימה שני לקוחות, אירועים, משימות וארבע דמויות משלה ואינה נשענת על אף
# חבילה קודמת. היא רצה אחרונה כי היא מזריעה תמחור וקונפיגורציית שדות שאינם
# מנוקים, והאירועים שלה יושבים ב-current_date+370.
OUT23=$($PSQL -d vl -f "$HERE/23_customer_board_and_approval.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT23"
OUT="$OUT
$OUT23"

echo
echo "== office defaults suite =="
# 24 מקימה לקוח, קבלן, אופני ביצוע ואירוע משלה. היא רצה אחרונה כי היא מזריעה
# אופני ביצוע גלובליים ומסתירה שדה טופס, ושניהם אינם מנוקים אחריה.
OUT24=$($PSQL -d vl -f "$HERE/24_office_defaults.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT24"
OUT="$OUT
$OUT24"

echo
echo "== price add-ons suite =="
# 25 מקימה לקוח, קבלן, אירוע, משימות וארבע דמויות משלה. היא רצה אחרונה כי היא
# סופרת את שורות היומן של האירוע שלה ומשאירה אחריה תוספות שאינן מנוקות.
# האירוע שלה יושב ב-current_date+410.
OUT25=$($PSQL -d vl -f "$HERE/25_price_addons.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT25"
OUT="$OUT
$OUT25"

echo
echo "== cancelled events and price add-ons suite =="
# 26 מקימה לקוח, שלושה אירועים ומשימות משלה, והאירועים שלה יושבים ב-
# current_date+420 — מעבר לכל טווח קודם, כדי שכל מספר בה יהיה של השורות שלה
# בלבד. היא רצה אחרונה כי היא מזריעה תוספות מחיר שאינן מנוקות אחריה.
OUT26=$($PSQL -d vl -f "$HERE/26_cancelled_and_addons.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT26"
OUT="$OUT
$OUT26"

echo
echo "== customer trucks and status suite =="
# 27 מקימה לקוח, אירוע, משאיות ומשימות משלה, ב-current_date+430. היא רצה
# אחרונה כי היא פותחת שדות לו״ז ללקוח שלה ומזריעה משאיות גלובליות שאינן
# מנוקות אחריה.
OUT27=$($PSQL -d vl -f "$HERE/27_customer_trucks_and_status.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT27"
OUT="$OUT
$OUT27"

echo
echo "== transport-only pricing suite =="
# 28 מקימה לקוח, אופני ביצוע, מחשבון ומשימות משלה ב-current_date+440. היא רצה
# אחרונה כי היא מזריעה אופני ביצוע גלובליים ומחשבון שאינם מנוקים אחריה.
OUT28=$($PSQL -d vl -f "$HERE/28_transport_only_pricing.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT28"
OUT="$OUT
$OUT28"

echo
echo "== performed-by (arko) suite =="
# 29 מקימה לקוח ארקו, אירוע ומשימות משלה ב-current_date+450. היא רצה אחרונה
# כי משימות ארקו מוסתרות מוייפר ב-RLS, וכל ספירה שלה היא של השורות שלה בלבד.
OUT29=$($PSQL -d vl -f "$HERE/29_performed_by_arko.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT29"
OUT="$OUT
$OUT29"

echo
echo "== event notes visibility suite =="
# 30 מקימה לקוח, אירוע וארבע דמויות משלה ב-current_date+460, ובודקת מי רואה
# מלל חופשי ומי רק רשומות מערכת.
OUT30=$($PSQL -d vl -f "$HERE/30_event_notes_visibility.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT30"
OUT="$OUT
$OUT30"

echo
echo "== recycle / status-approval suite =="
# 31 מקימה לקוח, אירוע ומשימות משלה ב-current_date+470: אירוע שנמחק יורד
# מהלו״ז, ביטול יורד במחיקה, מחיקה לצמיתות, ושינוי סטטוס אינו מפיל אישור.
OUT31=$($PSQL -d vl -f "$HERE/31_recycle_and_status_approval.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT31"
OUT="$OUT
$OUT31"

echo
echo "== contractor worker roles suite =="
# 32 מקימה קבלן, לקוח, אירוע ומשימה משלה ב-current_date+480, ובודקת הגדרת
# תפקידי עובד קבלן ושיבוץ לפיהם.
OUT32=$($PSQL -d vl -f "$HERE/32_contractor_worker_roles.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT32"
OUT="$OUT
$OUT32"

echo
echo "== customer own staff suite =="
# 33 מקימה שני לקוחות, אירוע, סגל עובדים ושלוש דמויות משלה ב-current_date+490.
# היא רצה אחרונה כי היא מזריעה סגל ושיבוצים שאינם מנוקים, ומשנה את משימת
# ההקמה של האירוע שלה ל"בוצע ע"י ארקו".
OUT33=$($PSQL -d vl -f "$HERE/33_customer_own_staff.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT33"
OUT="$OUT
$OUT33"

echo
echo "== customer monthly / locked dashboard suite =="
# 34 מקימה שני לקוחות משלה ב-current_date+500 — אחד עם עמלה ואחד בלי — ובודקת
# את הסיכום החודשי, את הסף החמור, ואת הדשבורד שנסגר ללקוח.
OUT34=$($PSQL -d vl -f "$HERE/34_customer_monthly_and_locked_dashboard.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT34"
OUT="$OUT
$OUT34"

echo
echo "== group payment / supplier pickup suite =="
# 35 מקימה לקוח, שני קבלנים, ספקים ושני אירועים משלה ב-current_date+500. היא
# רצה אחרי 34, שחולקת איתה את החלון: שורות 35 אינן קיימות בזמן שהיא נמדדת.
# תשלום לקבוצה שלמה (0146), ואיסוף מספקים על הלו״ז (0147).
OUT35=$($PSQL -d vl -f "$HERE/35_group_payment_and_supplier_pickup.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT35"
OUT="$OUT
$OUT35"

echo
echo "== contractor pool & event door suite =="
# 36 מקימה לקוח, קבלן, אירוע ושלוש דמויות משלה ב-current_date+520, מעבר לכל
# טווח אחר. היא משאירה אחריה שורת סגל מגושרת ושיבוצים שאינם מנוקים.
OUT36=$($PSQL -d vl -f "$HERE/36_contractor_pool_and_event_door.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT36"
OUT="$OUT
$OUT36"

echo
echo "== dashboard aggregates suite =="
# 37 מקימה שני לקוחות בעלי אותו שם ב-current_date+540, מעבר לכל טווח אחר,
# ובודקת ש-`dashboard_stats` מפריד ביניהם ונושא id לכל שורה (0151).
OUT37=$($PSQL -d vl -f "$HERE/37_dashboard_stats_identify_their_rows.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT37"
OUT="$OUT
$OUT37"

echo
echo "== location travels / no duplicate suite =="
# 38 מקימה לקוח, אירוע ושלוש משימות משלה ב-current_date + 550, מעבר לכל טווח
# אחר. היא רצה אחרונה כי היא משאירה אחריה משימות ומיקומים שאינם מנוקים,
# ובודקת שהמיקום של האירוע נוסע למשימות (0158) ושהשכפול ירד (0157).
OUT38=$($PSQL -d vl -f "$HERE/38_the_location_travels_and_no_duplicate.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT38"
OUT="$OUT
$OUT38"

echo
echo "== clock without a pin suite =="
# 39 מקימה לקוח בלי מחסן, אירוע בלי קואורדינטות, משימה ועובד משלה, ומעגנת את
# המשימה סביב now() — כל בדיקה בה היא החתמת שעון אמיתית. היא רצה אחרונה כי
# היא משאירה אחריה משימה ושיבוץ שאינם מנוקים, והאירוע שלה ב-current_date+560.
OUT39=$($PSQL -d vl -f "$HERE/39_clock_without_a_pin.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT39"
OUT="$OUT
$OUT39"

echo
echo "== a user deleted for good suite =="
# 40 מקימה לקוח, קבלן, אירוע, משימה ושלוש דמויות משלה ב-current_date + 570,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא *מוחקת* משתמש לצמיתות — ולכן שום
# חבילה שסופרת פרופילים, משמרות או שיבוצים לא יכולה לרוץ אחריה.
OUT40=$($PSQL -d vl -f "$HERE/40_a_user_can_be_deleted_for_good.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT40"
OUT="$OUT
$OUT40"

echo
echo "== the warehouse hour goes back suite =="
# 41 מקימה מחסן, לקוח, אירוע, עובד ושתי משימות משלה ב-current_date + 580, מעבר
# לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה משימות ושיבוצים שאינם
# מנוקים, ואינה נשענת על אף חבילה קודמת.
OUT41=$($PSQL -d vl -f "$HERE/41_the_warehouse_hour_goes_back.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT41"
OUT="$OUT
$OUT41"

echo
echo "== the worker asks to fix the hour suite =="
# 42 מקימה לקוח, שני עובדים ומנהל מאשר משלה ורשומות נוכחות סביב now(). היא רצה
# אחרונה כי היא משאירה אחריה רשומות נוכחות שאינן מנוקות, ואחת מהן יושבת
# ארבעים יום אחורה כדי לבדוק את חלון הדיווח.
OUT42=$($PSQL -d vl -f "$HERE/42_the_worker_asks_to_fix_the_hour.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT42"
OUT="$OUT
$OUT42"

echo
echo "== the shift ends where the last task ends suite =="
# 43 מקימה מחסן, לקוח, אירוע, ארבעה עובדים וחמש משימות משלה ב-current_date + 600,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה משימות, שיבוצים
# ורשומת נוכחות שאינם מנוקים, ואינה נשענת על אף חבילה קודמת.
OUT43=$($PSQL -d vl -f "$HERE/43_the_shift_ends_where_the_last_task_ends.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT43"
OUT="$OUT
$OUT43"

echo
echo "== the clock opens only in the shift suite =="
# 44 מקימה לקוח, קבלן, אירוע, שלושה עובדי סגל ועובד קבלן משלה, וארבע משימות
# שהיא מזיזה על ציר הזמן סביב now() — כל בדיקה בה היא החתמת שעון אמיתית.
# היא רצה אחרונה כי היא משאירה אחריה משימות ושיבוצים שאינם מנוקים,
# והאירוע שלה יושב ב-current_date + 610.
OUT44=$($PSQL -d vl -f "$HERE/44_the_clock_opens_only_in_the_shift.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT44"
OUT="$OUT
$OUT44"

echo
echo "== the list says what the event costs suite =="
# 45 מקימה לקוח, קבלן, שני אירועים, ארבע משימות וארבעה פרופילים משלה
# ב-current_date + 620, מעבר לכל טווח אחר. היא רצה אחרונה כי היא מוחקת רכות
# משימה משלה ומשאירה אחריה תמחור ותוספות שאינם מנוקים.
OUT45=$($PSQL -d vl -f "$HERE/45_the_list_says_what_the_event_costs.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT45"
OUT="$OUT
$OUT45"

echo
echo "== a quote for the end customer suite =="
# 46 מקימה לקוח, קבלן, ארבעה קהלים ואירוע משלה ב-current_date + 630, ואינה
# נשענת על אף חבילה קודמת. היא מפיקה שתי הצעות ומשאירה אותן.
OUT46=$($PSQL -d vl -f "$HERE/46_a_quote_for_the_end_customer.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT46"
OUT="$OUT
$OUT46"

echo
echo "== the contractor sees task by task suite =="
# 47 מקימה לקוח, שני קבלנים, אירוע, ארבע דמויות ומשימות משלה ב-current_date + 640,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא מוחקת רכות משימה משלה ומשאירה
# אחריה תמחור ושורות האצלה שאינם מנוקים.
OUT47=$($PSQL -d vl -f "$HERE/47_the_contractor_sees_task_by_task.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT47"
OUT="$OUT
$OUT47"

echo
echo "== the load heatmap suite =="
# 48 מקימה שני לקוחות, קבלן, שלוש משאיות, מחסן, שישה קהלים ומשימות משלה
# ב-current_date + 700, מעבר לכל טווח אחר. היא רצה אחרונה כי היא כותבת את
# app_settings['ops.capacity'] ומשאירה אותו כתוב, ומוחקת רכות משימה משלה.
OUT48=$($PSQL -d vl -f "$HERE/48_the_load_heatmap.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT48"
OUT="$OUT
$OUT48"

echo
echo "== the event arrives from viperflow suite =="
# 49 מקימה לקוח, חיבור, אירוע וארבע דמויות משלה, והאירוע שלה יושב על תאריך
# קבוע (2026-10-02) ולא על current_date — כל הבדיקה היא על המרת אזור זמן,
# ותאריך שזז עם יום ההרצה אינו יכול לאשר שהיא נכונה. היא רצה אחרונה כי היא
# משאירה אחריה אירוע, משימות, שורות ריהוט ומשלוחים שאינם מנוקים.
OUT49=$($PSQL -d vl -f "$HERE/49_the_event_arrives_from_viperflow.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT49"
OUT="$OUT
$OUT49"

echo
echo "== the customer worker has an account suite =="
# 50 מקימה שני לקוחות, אירוע, עובד בסגל וחמש דמויות משלה ב-current_date + 710,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא פותחת חשבון לעובד ומכבה אותו
# בסופה — כלומר היא משאירה פרופיל מחוק רכות ושיבוץ שאינם מנוקים.
OUT50=$($PSQL -d vl -f "$HERE/50_the_customer_worker_has_an_account.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT50"
OUT="$OUT
$OUT50"

echo
echo "== the order arrives from arco suite =="
# 51 מקימה לקוח, חיבור, מחשבון מחירים ושתי דמויות משלה, על תאריכים קבועים
# (2026-10-01..03) ולא על current_date — חצי הבדיקה היא על המרת אזור זמן.
# היא רצה אחרונה כי היא משאירה אחריה אירוע, משימות, מפרט, משלוחים ותור דיווח
# שאינם מנוקים.
OUT51=$($PSQL -d vl -f "$HERE/51_the_order_arrives_from_arco.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT51"
OUT="$OUT
$OUT51"

echo
echo "== the contractor hour is paid once suite =="
# 52 מקימה לקוח, קבלן, אירוע, ארבע משימות וחמש דמויות משלה ב-current_date + 760,
# מעבר לכל טווח אחר — הסכומים הגלובליים שהיא מודדת (margin_summary, payroll_summary)
# חייבים להיות של השורות שלה בלבד. היא רצה אחרונה כי היא משאירה אחריה משימות,
# שיבוצים ומשמרות שאינם מנוקים.
OUT52=$($PSQL -d vl -f "$HERE/52_the_contractor_hour_is_paid_once.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT52"
OUT="$OUT
$OUT52"

echo
echo "== the warehouse has a schedule suite =="
# 53 מקימה שני לקוחות, שני אירועים וחמש דמויות משלה ב-current_date + 810,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה שורות לו״ז מחסן
# שאינן מנוקות.
OUT53=$($PSQL -d vl -f "$HERE/53_the_warehouse_has_a_schedule.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT53"
OUT="$OUT
$OUT53"

echo
echo "== the cancelled event sends its crew home suite =="
# 54 מקימה לקוח, קבלן, שישה אירועים ושבע דמויות משלה ב-current_date + 820,
# מעבר לכל טווח אחר — ואירוע אחד לפני היום, כי משימה שעברה היא מה שנבדק בו.
# היא רצה אחרונה כי היא מבטלת ומוחקת אירועים ומשאירה אחריה משמרת פתוחה.
OUT54=$($PSQL -d vl -f "$HERE/54_the_cancelled_event_sends_its_crew_home.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT54"
OUT="$OUT
$OUT54"

echo
echo "== the worker sees their pay suite =="
# 55 מקימה שלוש דמויות משלה, והמשמרות שלהן ב-current_date + 860, מעבר לכל
# טווח אחר. היא רצה אחרונה כי היא משאירה אחריה רשומות נוכחות שאינן מנוקות.
OUT55=$($PSQL -d vl -f "$HERE/55_the_worker_sees_their_pay.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT55"
OUT="$OUT
$OUT55"

echo
echo "== the crew is people and all of them suite =="
# 56 מקימה לקוח, קבלן, שלוש דמויות ומשימה משלה ב-current_date + 870, מעבר
# לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה משימה ושיבוצים שאינם
# מנוקים.
OUT56=$($PSQL -d vl -f "$HERE/56_the_crew_is_people_and_all_of_them.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT56"
OUT="$OUT
$OUT56"

echo
echo "== the event stops listening suite =="
# 57 מקימה לקוח, חיבור ViperFlow, שתי דמויות והזמנה משלה, על תאריך קבוע
# (2031-05-15) מעבר לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה אירוע,
# משימות, שורות ריהוט ומשלוחים שאינם מנוקים.
OUT57=$($PSQL -d vl -f "$HERE/57_the_event_stops_listening.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT57"
OUT="$OUT
$OUT57"

echo
echo "== the event says what was paid suite =="
# 58 מקימה שני לקוחות, ארבעה אירועים וחמש דמויות משלה ב-current_date + 900,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה אירועים, משימות
# ותקבולים שאינם מנוקים.
OUT58=$($PSQL -d vl -f "$HERE/58_the_event_says_what_was_paid.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT58"
OUT="$OUT
$OUT58"

echo
echo "== the wallet counts the cash suite =="
# 59 מקימה לקוח, שני אירועים וארבע דמויות משלה ב-current_date + 950. היא
# רצה אחרי 58 כי הארנק סופר את כל התקבולים במזומן במסד, ובודקת הפרשים בלבד.
OUT59=$($PSQL -d vl -f "$HERE/59_the_wallet_counts_the_cash.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT59"
OUT="$OUT
$OUT59"

echo
echo "== the payments screen picks a customer suite =="
# 60 מקימה שלושה לקוחות, שלושה אירועים ושתי דמויות משלה ב-current_date + 980,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה אירועים, הכנסות
# ותקבולים שאינם מנוקים.
OUT60=$($PSQL -d vl -f "$HERE/60_the_payments_screen_picks_a_customer.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT60"
OUT="$OUT
$OUT60"

echo
echo "== the tasks leave with the event suite =="
# 61 מקימה לקוח ושלושה אירועים משלה ב-current_date + 1010, מעבר לכל טווח אחר,
# ומוחקת אותם. היא רצה אחרונה כי היא משאירה אחריה אירועים ומשימות מחוקים.
OUT61=$($PSQL -d vl -f "$HERE/61_the_tasks_leave_with_the_event.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT61"
OUT="$OUT
$OUT61"

echo
echo "== the cibus meets the clock suite =="
# 62 מקימה ארבע דמויות, משמרות ומשיכות סיבוס משלה ב-current_date + 1040,
# מעבר לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה נוכחות ומשיכות.
OUT62=$($PSQL -d vl -f "$HERE/62_the_cibus_meets_the_clock.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT62"
OUT="$OUT
$OUT62"

echo
echo "== the chairs have a line of their own suite =="
# 63 מקימה לקוח, חיבור, ארבע דמויות והזמנה משלה ב-current_date + 1070, מעבר
# לכל טווח אחר. היא רצה אחרונה כי היא משאירה אחריה אירוע, הכנסות, משלוחים
# והתראות שאינם מנוקים.
OUT63=$($PSQL -d vl -f "$HERE/63_the_chairs_have_a_line_of_their_own.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT63"
OUT="$OUT
$OUT63"

echo
echo "== the free items have a line of their own suite =="
# 64 מקימה לקוח ("שיא עיצובים", בשביל כרטיס הלקוח בדשבורד), חיבור, שלוש
# דמויות והזמנה משלה ב-current_date + 1100, מעבר לכל טווח אחר. היא רצה
# אחרונה כי היא משאירה אחריה אירוע, הכנסות, משלוחים והתראות שאינם מנוקים.
OUT64=$($PSQL -d vl -f "$HERE/64_the_free_items_have_a_line_of_their_own.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT64"
OUT="$OUT
$OUT64"

echo
echo "== what you set is what they see suite =="
# 65 מקימה שני לקוחות, שני קבלנים, שלושה אירועים וארבע משימות משלה ב-
# current_date + 1130, מעבר לכל טווח אחר, ושלוש־עשרה דמויות. היא רצה אחרונה
# כי היא משאירה אחריה אירועים מאושרים, התראות ושורת קישור ל-ViperFlow.
OUT65=$($PSQL -d vl -f "$HERE/65_what_you_set_is_what_they_see.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT65"
OUT="$OUT
$OUT65"

echo
echo "== the owner picks the pages suite =="
# 66 מקימה שני לקוחות, קבלן ותשע דמויות משלה, ואינה נוגעת באירועים או
# במשימות. היא משאירה אחריה דפים מוסתרים על תפקידים משותפים (עובד, ראש
# צוות, נהג) ועל "מנהלי מערכת" — ולכן היא רצה אחרונה.
OUT66=$($PSQL -d vl -f "$HERE/66_the_owner_picks_the_pages.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT66"
OUT="$OUT
$OUT66"

echo
echo "== the calendar answers in time suite =="
# 67 מקימה לקוח, שני עובדים ושלושה אירועים משלה ב-current_date + 1140..1142,
# מעבר לטווחים של 65, ואינה משנה תפקידים משותפים.
OUT67=$($PSQL -d vl -f "$HERE/67_the_calendar_answers_in_time.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT67"
OUT="$OUT
$OUT67"

echo
echo "== the payslip finds its owner suite =="
# 68 מקימה לקוח ושש דמויות משלה, ושני קבצי תלושים לחודשים 2031-05/06 —
# תאריכים שאף חבילה אחרת אינה נוגעת בהם. היא משאירה אחריה התראת
# `payslip_available` אחת ושורת צימוד, ואינה משנה תפקידים משותפים.
OUT68=$($PSQL -d vl -f "$HERE/68_the_payslip_finds_its_owner.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT68"
OUT="$OUT
$OUT68"

# ‏69: מדרגות ביטוח לאומי מעסיק וקריאת הסכומים מחדש (0219). משנה את המדרגות
# (הגדרה אחת לכל המסד) ומשאירה אותן ריקות; אף חבילה אחרת אינה נשענת עליהן.
OUT69=$($PSQL -d vl -f "$HERE/69_the_owner_sets_the_employer_cost.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT69"
OUT="$OUT
$OUT69"

# ‏70: תלוש לעובד קבלן ו"ללא שיוך" (0220). קבלן, לקוח ופרופילים משלה; משאירה
# אחריה התראת `payslip_available` אחת לעובד הקבלן.
OUT70=$($PSQL -d vl -f "$HERE/70_the_contractor_worker_gets_a_payslip.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT70"
OUT="$OUT
$OUT70"

# ‏71: למדרגות יש תקופה (0223). פותחת וסוגרת סטים של מדרגות; משאירה אחריה
# בלי אף סט פעיל, כמו ש-69 מצאה.
OUT71=$($PSQL -d vl -f "$HERE/71_the_brackets_have_a_term.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT71"
OUT="$OUT
$OUT71"

# ‏72: מחיקה שמנהל שאינו אדמין יכול לעשות (0225). רושמת ומוחקת שורות משלה.
OUT72=$($PSQL -d vl -f "$HERE/72_deletes_that_managers_can_do.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT72"
OUT="$OUT
$OUT72"

# ‏73: לו״ז המחסן נגזר מהשטח (0226). לקוחות, אירועים ופרופילים משלה
# ב-current_date + 1200; משאירה אחריה שורות לו״ז מחסן.
OUT73=$($PSQL -d vl -f "$HERE/73_the_warehouse_follows_the_field.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT73"
OUT="$OUT
$OUT73"

# ‏74: משימות ניהול (0227–0230). מנהל מערכת שני משלה, משימות יחסיות ל-now();
# מנקה אחריה את המשימות וההתראות שלה.
OUT74=$($PSQL -d vl -f "$HERE/74_the_war_room.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT74"
OUT="$OUT
$OUT74"

# ‏75: חשבוניות (0233). חברה, חשבוניות וחשבון Gmail משלה בחודשי 2031;
# מסירה אחריה (soft delete) את החשבוניות ואת החברה.
OUT75=$($PSQL -d vl -f "$HERE/75_invoices.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT75"
OUT="$OUT
$OUT75"

# ‏76: הלקוח רואה את עובדי הקבלן בלו״ז (0234). לקוחות, קבלן ומשימה משלה
# ב-current_date + 1260; משאירה אחריה את הנתונים שלה.
OUT76=$($PSQL -d vl -f "$HERE/76_the_customer_sees_the_contractor_crew.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT76"
OUT="$OUT
$OUT76"

# ‏77: עוזר הוואטסאפ (0236). משתמשים, לקוח ואירוע משלה ב-current_date + 1300,
# קישורים ושיחה פרטית מדומה; משאירה אחריה את הנתונים שלה.
OUT77=$($PSQL -d vl -f "$HERE/77_whatsapp_assistant.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT77"
OUT="$OUT
$OUT77"

# ‏78: ההרשאות נטענות בזמן (0237). משווה את get_my_permissions ל-app.has
# ולפונקציות השדות לכל פרופיל פעיל; פרופיל משלה, משאירה אותו אחריה.
OUT78=$($PSQL -d vl -f "$HERE/78_the_permissions_load_in_time.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT78"
OUT="$OUT
$OUT78"

# ‏79: ההתראות הולכות אחרי השרת (0238). כתובת וסוד מה-GUC, הרשאות; בלי נתונים.
OUT79=$($PSQL -d vl -f "$HERE/79_the_notifications_follow_the_server.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT79"
OUT="$OUT
$OUT79"

# ‏80: בדיקת ההרשאה מתוכננת פעם אחת (0239). משווה את גרסאות ה-plpgsql לגרסאות
# ה-SQL הקודמות לכל צורת הרשאות; בלי נתונים, מסירה את ההעתקים אחריה.
OUT80=$($PSQL -d vl -f "$HERE/80_the_permission_check_is_planned_once.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT80"
OUT="$OUT
$OUT80"

# ‏81: קוד הרכב, ביטוח ורישיון נהג (0240). RLS על driver_licenses, נתיב
# הרישיונות בדלי, ותאריכים עם שנה בת 5 ספרות נדחים.
OUT81=$($PSQL -d vl -f "$HERE/81_vehicle_code_insurance_driver_license.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT81"
OUT="$OUT
$OUT81"

# ‏82/83: מסך הקיר (0202/0203) — הועברו מהענף claude/wall-feed-crew, שכבר בפרודקשן.
# 82 יושבת ביולי ארבע שנים קדימה, 83 ב-current_date + 900; שתיהן כותבות סוד ל-Vault
# ומשאירות נתונים אחריהן.
OUT82=$($PSQL -d vl -f "$HERE/82_wall_feed.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT82"
OUT="$OUT
$OUT82"

OUT83=$($PSQL -d vl -f "$HERE/83_wall_crew_names.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT83"
OUT="$OUT
$OUT83"

# ‏84: מסך הקיר רואה את העבודה ואת הרווח (0241). לו״ז מחסן, משימות ניהול, איחור
# בהחתמה וסיימו לאחרונה ב-current_date + 1400; הרווח של הקיר מול הסקשן של הדשבורד.
OUT84=$($PSQL -d vl -f "$HERE/84_wall_work_and_profit.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT84"
OUT="$OUT
$OUT84"

# ‏85: ההובלה נערכת ביד והסנכרון ממשיך (0242). אירוע ב-current_date + 1120,
# משאיר אחריו אירוע, הכנסות, משלוחים והתראות.
OUT85=$($PSQL -d vl -f "$HERE/85_the_haulage_is_edited_by_hand.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT85"
OUT="$OUT
$OUT85"

# ‏86: ראש הצוות פותח את המשימה ב-ViperFlow (0243). אירוע ב-current_date + 1130;
# קליטת הקישור, מי רואה אותו, ראש צוות בשלוש בריכות, וההחתמה שנסגרת.
OUT86=$($PSQL -d vl -f "$HERE/86_the_team_lead_opens_the_viperflow_task.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT86"
OUT="$OUT
$OUT86"

# ‏87: אישור לביצוע פר משימה, ו"לא מאושר לביצוע" (0244). אירועים ב-current_date + 1140..1142;
# משימה, אירוע, מעבר לארקו, החזרה, עריכת לקוח, הקריאה הישנה.
OUT87=$($PSQL -d vl -f "$HERE/87_approval_per_task.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT87"
OUT="$OUT
$OUT87"

# ‏88: עריכת לקוח בפרט של משימה מורידה מאישור את המשימה בלבד (0245). אירוע ב-current_date + 1150;
# מהלו״ז ומטופס האירוע, ערך זהה, עריכת משרד, ושינוי ברמת האירוע.
OUT88=$($PSQL -d vl -f "$HERE/88_a_task_edit_unapproves_the_task.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT88"
OUT="$OUT
$OUT88"

# ‏89: הרכב מראה איפה הוא (0246). רכבים 89-*; המפתח (צוות, כבוי, מסוכן), מי מקבל
# את רשימת המכשירים לשאילתה, ומכשיר אחד לרכב חי אחד.
OUT89=$($PSQL -d vl -f "$HERE/89_the_vehicle_shows_where_it_is.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT89"
OUT="$OUT
$OUT89"

# ‏90: הרכב היה צריך כבר לצאת (0247). רכבים 90-*; כבוי כברירת מחדל, ההגדרות
# (fleet.settings + טווחים), מי ומתי (מחסן/שטח, החלון), התראה אחת למנהלים,
# מעקב ו"יצא לדרך", סגירה שקטה, הרישום למנהלים בלבד.
OUT90=$($PSQL -d vl -f "$HERE/90_the_vehicle_should_have_left.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT90"
OUT="$OUT
$OUT90"

# ‏91: התראת היציאה מגיעה רחוק יותר (0248). רכבים 91-*; נמענים נוספים ושעות
# הסימן בהגדרות, עובד קבלן כנהג (הצמדה, הרשימה, השומר), הבדיקה וההתראות עליו.
OUT91=$($PSQL -d vl -f "$HERE/91_the_departure_alert_reaches_further.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT91"
OUT="$OUT
$OUT91"

# ‏92: לאירוע יש מחיר סופי (0249). אירועים ב-current_date + 1400; מי קובע, היתרה
# מול הסופי, מסך התשלומים והסיכום, ההפרש בפילוח (מהריהוט) וברווח, "החישוב זז",
# אירוע שבוטל, אפס וביטול, יומן בלי סכומים.
OUT92=$($PSQL -d vl -f "$HERE/92_the_event_has_a_final_price.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT92"
OUT="$OUT
$OUT92"

# ‏93: עוזר ה-AI באפליקציה (0250). דמויות 93a1/93a2/93c1; המפתח למנהלי מערכת בלבד,
# הכול סגור ל-authenticated, השינוי שממתין לאישור (אחד, של מי שביקש, נתפס פעם אחת,
# פג), יומן השימוש בלי טקסט והתקרה, השאילתה החופשית (SELECT אחד, קריאה בלבד,
# בלי החלפת תפקיד) והסיכום היומי (חלון השעה, פעם ליום, ההתראה).
OUT93=$($PSQL -d vl -f "$HERE/93_the_ai_assistant_in_the_app.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT93"
OUT="$OUT
$OUT93"

# ‏94: התראות המנהלים מגיעות גם לעובדים נוספים (0251). דמויות 94a1/94a2/94b1/94b2/94c1;
# מי מצרף ולמה, מסירה פעם אחת לנבחר כשיש שני מנהלים, ערוצים לפי מדיניות המנהלים,
# המסך שלו, והסרה.
OUT94=$($PSQL -d vl -f "$HERE/94_admin_notifications_reach_further.sql" 2>&1 | grep -v '^[0-9a-f-]\{36\}$' | grep -v '^$')
echo "$OUT94"
OUT="$OUT
$OUT94"

echo
FAILED=$(echo "$OUT" | grep -c '^FAIL' || true)
echo "pass: $(echo "$OUT" | grep -c '^pass')   FAIL: $FAILED"
[ "$FAILED" -eq 0 ]
