# מיקום רכבים מוייפר פליט (0246)

וייפר לוגיסטיקס מציגה מיקום של רכבים מתוך **וייפר פליט** (מערכת האיתור, מאגר `traccar-web`).
המיקומים לא נשמרים אצלנו: כל צפייה נשאלת חי דרך ה-API של וייפר פליט, שמפעיל את כללי הפרטיות
שלו (אין מיקום מחוץ לשעות העבודה שהוגדרו שם, או כשהנהג במצב פרטי) ורושם כל צפייה ביומן הצפייה
שלו, עם השם של מי שצפה כאן.

## איך זה בנוי

```
דפדפן ──▶ fleet-locations (פונקציית קצה, JWT) ──▶ וייפר פליט public-api /v1/locations/* ──▶ Traccar
              │  שואלת את המסד שלנו בשם המשתמש:
              └─ fleet_location_targets() — רק עם fleet.location_view, רק רכבים מקושרים
```

- **הקישור**: `vehicles.fleet_device_id` = מזהה המכשיר ב-Traccar. בכרטיס הרכב ← "פרטים" ←
  "איתור (וייפר פליט)" בוחרים את הרכב מתוך הרשימה של וייפר פליט (`fleet.edit`). רכב אחד בפליט
  משויך לרכב חי אחד כאן.
- **ההרשאה**: `fleet.location_view` ("צפייה במיקום רכבים") — צוות בלבד, כבויה כברירת מחדל,
  מסומנת מסוכנת. אדמין מחזיק אותה תמיד.
- **המסך**: כרטיס הרכב ← לשונית "מיקום" (רק לרכב מקושר ולמי שמחזיק את המפתח): המיקום עכשיו
  (מתרענן כל 30 שניות), מפה, ובחירת יום — נסיעות, מרחק, ומסלול; לחיצה על נסיעה מדגישה אותה.
- **בלו״ז העבודה** (`/board`): ליד איש צוות שהוא הנהג הקבוע של רכב מקושר מופיע סימן רכב — רק
  במשימה של היום שעוד לא נגמרה (שעת ההתחלה המאוחרת מבין מחסן/שטח + משך המשימה, או 4 שעות; בלי
  שעה — כל היום), ורק עם `fleet.location_view`. הסימן נבנה מהמסד שלנו (`fleet_location_targets`)
  בלי לשאול את הצי; לחיצה פותחת את המיקום עכשיו (נשאל מהצי רק אז, ונרשם ביומן הצפייה שלו) וקישור
  ל"מסלול ונסיעות" של הרכב. בטבלה (תאי "ראש צוות" ו"צוות") ובכרטיסים בנייד.
- **הדפדפן לעולם לא רואה את המפתח** ולא שולח מזהה מכשיר — רק מזהה רכב שלנו, והמסד מחליט.

קוד: `supabase/functions/fleet-locations/index.ts`, החצי הטהור `supabase/functions/_shared/fleet.ts`
(+ בדיקות), `src/features/vehicles/{fleetLocation,fleetQueries}.ts`, `VehicleLocationTab.tsx`,
`FleetLinkCard.tsx`, `FleetMap.tsx`, `BoardVehicleMark.tsx` (הלו״ז). מסד: מיגרציה 0246, חבילת בדיקות 89.

## הפעלה — צעד אחרי צעד

### בוייפר פליט (פעם אחת)

1. **משתמש קריאה ב-Traccar.** ב-Traccar פותחים משתמש חדש (למשל `viper-api`), מסמנים
   "קריאה בלבד", ומשייכים אליו את כל הרכבים (או את הקבוצה שלהם). בעמוד המשתמש ← "טוקן" ←
   יוצרים טוקן ומעתיקים.
2. **שני משתנים לפונקציות של וייפר פליט** — ב-VPS, בקובץ `.env` של ה-Supabase של וייפר פליט
   (`/docker/viper-fleet/.env`), ובהגדרת שירות `functions` ב-docker compose (כמו המשתנים האחרים
   שהוא מקבל):
   ```
   TRACCAR_URL=http://<שם הקונטיינר של traccar>:8082   # אותה כתובת ש-traccar-auth משתמש בה
   TRACCAR_API_TOKEN=<הטוקן מסעיף 1>
   ```
   **לא ב-Vercel**: Vercel מגיש רק את האתר, ומשתנה שם לא מגיע לפונקציה — ומשתנה `VITE_*` נחשף
   בדפדפן.
3. **פריסה** ממאגר `traccar-web`: `sh deploy/migrate.sh` ואז `sh deploy/functions.sh`
   (מפעיל מחדש את קונטיינר הפונקציות, כך שהמשתנים נטענים).
4. **מפתח API**: בוייפר פליט ← צי ← חיבורים ← מפתחות API ← "מפתח חדש": קריאה בלבד, ולסמן
   **"גם מיקומי רכבים"** (דורש הרשאת ניהול פרטיות). להעתיק את המפתח — הוא מוצג פעם אחת.

### בוייפר לוגיסטיקס

5. **המיגרציה**: `supabase/migrations/0246_the_vehicle_shows_where_it_is.sql`.
6. **הפונקציה**: להעתיק `supabase/functions/fleet-locations/` ו-`supabase/functions/_shared/fleet.ts`
   ל-`docker/volumes/functions/` ב-VPS (JWT נשאר דולק — אין צורך בחריגה ב-`main/index.ts`).
7. **שני סודות** לשירות `functions` של וייפר לוגיסטיקס ב-VPS:
   ```
   VIPER_FLEET_API_URL=https://viper-fleet-api.srv2122641.hstgr.cloud
   VIPER_FLEET_API_KEY=vf_…   # המפתח מסעיף 4
   ```
   ולהפעיל מחדש את קונטיינר הפונקציות.
8. **הרשאה**: לתת `fleet.location_view` לתפקידים/לאנשים שצריכים לראות מיקום (מנהלים — אוטומטית).
9. **קישור**: בכל רכב ← "פרטים" ← "איתור (וייפר פליט)" ← לבחור את הרכב המתאים.

עד שסעיפים 1–4 ו-6–7 גמורים, המסכים אומרים "וייפר פליט עוד לא מחובר", ושאר המערכת לא מושפעת.

## בדיקה

- `npx vitest run supabase/functions/_shared/fleet.test.ts src/features/vehicles/fleetLocation.test.ts`
- `bash supabase/tests/run.sh` (חבילה 89).
- אחרי ההגדרה: כרטיס רכב מקושר ← "מיקום". ביומן הצפייה של וייפר פליט (צי ← פרטיות) מופיעה שורה
  "מערכת מחוברת (API)" עם השם שלך.

## התראה כשהרכב לא יצא (0247)

X דקות לפני משמרת של עובד שהוא הנהג הקבוע של רכב מקושר, אם הרכב עוד לא זז — מנהלי המערכת מקבלים
התראה (באפליקציה ובפוש), ואם הוא זז אחר כך — "יצא לדרך".

- **מי ומתי**: המשמרת מ-`app.planned_shifts_many` — ההתחלה לפי מה שמסומן לעובד, מחסן או שטח, רק
  משימות משובצות. הבדיקה הראשונה מרגע ש"X דקות לפני" הגיע ועד 15 דקות אחרי ההתחלה; המעקב אחרי
  התראה — עד שעתיים אחרי ההתחלה, ואז נסגר בשקט.
- **"זז"**: וייפר פליט `/v1/locations/movement` — האם הרכב התרחק לפחות N מטרים מהמקום שבו עמד,
  מאז נקודה שלפני המשמרת. כן/לא ומתי בלבד: שום מיקום לא חוזר ולא נשמר.
- **ההגדרות**: הגדרות ← "התראת יציאה" (`fleet.settings`): הפעלה, כמה דקות לפני (30), מה נחשב
  "זז" (300 מ׳), מאיזו נקודה סופרים (120 דק׳ לפני המשמרת). כבוי כברירת מחדל. באותה לשונית, למנהלים:
  20 הבדיקות האחרונות.
- **פעם אחת**: כל (עובד, רכב, תחילת משמרת) נרשם ב-`fleet_departure_checks` — התראה אחת, לא אחת
  לכל 5 דקות. שאלה שנכשלה בדרך לא נרשמת, והסריקה הבאה שואלת שוב.

```
pg_cron כל 5 דק׳ ──▶ app.fleet_departure_kick() ──pg_net──▶ fleet-departure-sweep (x-sweep-secret)
   ├─ fleet_departure_due()       מי צריך בדיקה עכשיו (המסד שלנו)
   ├─ וייפר פליט /v1/locations/movement
   └─ fleet_departure_report()    רישום + התראה למנהלים
```

קוד: מיגרציה 0247, חבילת בדיקות 90, `supabase/functions/fleet-departure-sweep/index.ts`, החצי הטהור
ב-`_shared/fleet.ts` (`movementBatches`, `departureResults`), `src/features/vehicles/FleetDepartureTab.tsx`.

### הפעלה

אחרי שסעיפים 1–9 למעלה עובדים:

10. **המיגרציה**: `supabase/migrations/0247_the_vehicle_should_have_left.sql` (יוצרת גם את משימת
    pg_cron `fleet-departure-5min`).
11. **הפונקציה**: להעתיק `supabase/functions/fleet-departure-sweep/` (ואת `_shared/fleet.ts` המעודכן)
    ל-`docker/volumes/functions/`. **בלי JWT** — מי שקורא לה הוא pg_net: להוסיף `fleet-departure-sweep`
    לרשימת `NO_JWT` ב-`main/index.ts` (ראו `SELF_HOSTING.md` §3.3).
12. **סוד משותף** — מחרוזת אקראית אחת, בשני מקומות:
    - לשירות `functions`: `FLEET_DEPARTURE_SECRET=<הסוד>` (+ `VIPER_FLEET_API_URL`/`KEY` שכבר שם),
      ולהפעיל מחדש.
    - ב-Vault של המסד:
      ```sql
      select vault.create_secret('http://api-gw:8000/functions/v1/fleet-departure-sweep', 'fleet_departure_url');
      select vault.create_secret('<הסוד>', 'fleet_departure_secret');
      ```
13. **הפעלה**: הגדרות ← "התראת יציאה" ← "לשלוח התראות". פוש נשלח רק כשהפוש מופעל במערכת
    (`SELF_HOSTING.md`, התראות).
14. **בדיקה**: `select app.fleet_departure_kick();` ואז ב-`net._http_response` התשובה האחרונה —
    `{"enabled":true,"checks":…}`. בוייפר פליט, ביומן הצפייה: "ViperLogistics (התראת יציאה)".
