-- 0251: התראות של מנהלי המערכת מגיעות גם לעובדים נוספים
--
-- הבקשה (בעל המערכת): "אני רוצה שאוכל להגדיר התראות שיש לאדמין שיהיו גם לעוד
-- עובדים" — למשל לתת לאיש צוות שאינו אדמין את ההתראות על אירועי לקוחות,
-- ViperFlow/ארקו, נוכחות וקבלנים, כמו שהאדמינים מקבלים.
--
-- למה לא מספיק "חריג אישי" (0046/0086): החריג רק מכריע אם התראה שכבר נוצרה
-- לאדם תוצג / תישלח. המולידים של התראות המנהלים (0110, 0190, 0199, 0212, 0244)
-- עוברים בלולאה על `profiles where is_admin`, ולכן לאיש צוות אין בכלל שורה
-- שאפשר להדליק.
--
-- הפתרון במקום אחד, בלי לגעת בעשרה מולידים: `app.notify` (0054). כשההתראה
-- נמסרת לאדמין, והסוג מסומן `extra_recipients` בקטלוג, היא נמסרת גם לכל מי
-- שנבחר לסוג הזה ב-`notification_extra_recipients` — באותה כותרת, באותו טקסט
-- ועל אותה ישות. מכיוון שהמולידים קוראים ל-`app.notify` פעם לכל אדמין, הנמען
-- הנוסף מוגן מכפילות: שורה זהה (סוג, ישות, כותרת, גוף) שכבר נוצרה לו באותה
-- טרנזקציה (`created_at = now()`) אינה נוצרת שוב. השמירה הזאת חלה רק על מי
-- שאינו אדמין ורק על סוגים מסומנים — מה שהאדמינים מקבלים לא משתנה.
--
-- "כמו האדמינים" (בחירת בעל המערכת): נמען נוסף נמדד בערוצים מול מדיניות קהל
-- המנהלים לאותו סוג (`app.notification_audience_for`), לא מול קהל הצוות. חריג
-- אישי שנקבע לו עדיין גובר — כך אפשר לכבות לו push בלבד.
--
-- מי שפעל בעצמו אינו מקבל על פעולתו (כמו המולידים: `app.profile_id()`). אם
-- אף אדמין לא קיבל את ההתראה (למשל האדמין היחיד הוא שפעל), גם הנמען הנוסף לא
-- יקבל — ההרחבה רוכבת על המסירה לאדמינים.
--
-- הסוגים שנפתחים (11): כל ההתראות שנשלחות לכל המנהלים כשידור אחד — אירוע
-- חדש / עדכון / ביטול / מפרט של לקוח, שינוי ב-ViperFlow, עמלה לא מעודכנת,
-- הזמנה מארקו, מעבר בין ארקו לוייפר, קבלן שיבץ עובד, כניסה / יציאה בשעון.
-- לא נפתחים: משימות ניהול והסיכום היומי (אישיים לכל אדמין ונפתחים רק להם),
-- וייצאת רכב (יש לה רשימת נמענים משלה, 0248), ומה שנשלח לפי הרשאה
-- (נוכחות לאישור, מסמכי רכב) — שם נותנים את ההרשאה.
--
-- רק אנשי צוות פעילים שאינם אדמין: התוכן פנימי (שמות לקוחות, סכומים בעמלה).
-- הקישור בהתראה מחושב לכל נמען (0054), אבל ההתראה אינה פותחת הרשאה — מי שאין
-- לו הרשאה לאירוע יראה את ההתראה ולא את האירוע.

-- ===== 1. הקטלוג: אילו סוגים אפשר להרחיב =====================================

alter table notification_types
  add column if not exists extra_recipients boolean not null default false;

comment on column notification_types.extra_recipients is
  'ההתראה נשלחת לכל המנהלים, ואפשר לצרף אליה עובדים נוספים (0251)';

update notification_types set extra_recipients = true
 where key in ('event_created', 'event_updated', 'event_cancelled', 'spec_uploaded',
               'viperflow_order_changed', 'income_commission_stale', 'arco_order_received',
               'task_performed_by_changed', 'contractor_worker_assigned',
               'attendance_clock_in', 'attendance_clock_out');

-- ===== 2. הנמענים הנוספים ==================================================

create table notification_extra_recipients (
  type       text not null references notification_types(key) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references profiles(id) on delete set null,
  primary key (type, profile_id)
);

comment on table notification_extra_recipients is
  'עובדים שמקבלים התראת מנהלים מסוג מסוים כמו האדמינים (0251). נכתב רק דרך notification_extra_recipient_set';

create index notification_extra_recipients_profile_idx
  on notification_extra_recipients (profile_id);

alter table notification_extra_recipients enable row level security;
revoke all on notification_extra_recipients from anon;
revoke insert, update, delete on notification_extra_recipients from authenticated;

create policy ner_select on notification_extra_recipients for select to authenticated
  using ((select app.is_admin()) or (select app.has('notifications.manage')));

create trigger notification_extra_recipients_audit after insert or update or delete
  on notification_extra_recipients for each row execute function app.audit();

-- ===== 3. כתיבה ==============================================================

create or replace function notification_extra_recipient_set(
  p_type text, p_profile uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_profile profiles;
begin
  perform app.require('notifications.manage');

  if not exists (select 1 from notification_types t
                  where t.key = p_type and t.extra_recipients) then
    raise exception 'אי אפשר לצרף נמענים נוספים להתראה הזאת' using errcode = 'P0001';
  end if;

  if not coalesce(p_on, false) then
    delete from notification_extra_recipients
     where type = p_type and profile_id = p_profile;
    return;
  end if;

  select * into v_profile from profiles where id = p_profile;
  if v_profile.id is null or not v_profile.is_active or v_profile.deleted_at is not null then
    raise exception 'המשתמש אינו פעיל' using errcode = 'P0001';
  end if;
  if v_profile.user_kind <> 'staff' then
    raise exception 'אפשר לצרף רק אנשי צוות' using errcode = 'P0001';
  end if;
  if v_profile.is_admin then
    raise exception 'מנהל מערכת כבר מקבל את ההתראה הזאת' using errcode = 'P0001';
  end if;

  insert into notification_extra_recipients (type, profile_id, created_by)
  values (p_type, p_profile, app.profile_id())
  on conflict (type, profile_id) do nothing;
end $$;

revoke execute on function notification_extra_recipient_set(text, uuid, boolean) from anon, public;
grant execute on function notification_extra_recipient_set(text, uuid, boolean) to authenticated;

-- ===== 4. "כמו האדמינים": הקהל שמולו נמדדים הערוצים ======================

create or replace function app.notification_audience_for(p_profile uuid, p_type text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p.is_admin then 'admin'
    when exists (select 1 from notification_extra_recipients x
                   join notification_types t on t.key = x.type and t.extra_recipients
                  where x.profile_id = p.id and x.type = p_type) then 'admin'
    else p.user_kind::text end
    from profiles p where p.id = p_profile
$$;

revoke execute on function app.notification_audience_for(uuid, text) from anon, public;
grant execute on function app.notification_audience_for(uuid, text) to authenticated;

-- הגוף מ-0086 במלואו; שלב 5 שואל את הקהל לפי הסוג.
create or replace function app.notification_enabled(
  p_profile uuid, p_type text, p_channel text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg  jsonb;
  v_mode text;
begin
  if p_profile is null then return false; end if;

  -- 1. נמען לא פעיל או מחוק
  if not exists (select 1 from profiles p
                  where p.id = p_profile and p.is_active and p.deleted_at is null) then
    return false;
  end if;

  -- 2. הערוץ כבוי במערכת + 3. הסוג מושתק גלובלית
  if p_channel <> 'inapp' then
    v_cfg := app.attendance_config('notifications.' || p_channel);
    if not coalesce((v_cfg ->> 'enabled')::boolean, false) then return false; end if;
    if coalesce(v_cfg -> 'muted_types', '[]'::jsonb) ? p_type then return false; end if;
  end if;

  -- 4. חריג אישי שקבע מנהל
  select o.mode into v_mode from notification_policy_overrides o
   where o.profile_id = p_profile and o.type = p_type and o.channel = p_channel;

  -- 5. מדיניות הקהל (נמען נוסף נמדד כמנהל, 0251)
  if v_mode is null then
    select p.mode into v_mode from notification_policies p
     where p.audience = app.notification_audience_for(p_profile, p_type)
       and p.type = p_type and p.channel = p_channel;
  end if;

  -- 6. ברירת המחדל בקטלוג
  if v_mode is null then
    v_mode := app.notification_default_mode(p_type, p_channel);
  end if;

  -- 7. סוג שאינו בקטלוג — התאימות לאחור מ-0030
  if v_mode is null then
    v_mode := case when p_channel = 'push' then 'off' else 'opt_out' end;
  end if;

  return v_mode in ('opt_out', 'forced');
end $$;

-- הגוף מ-0086 במלואו; אותו שינוי בשלב הקהל.
create or replace function app.notification_cell(p_profile uuid, p_type text, p_channel text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_mode text;
  v_chan boolean := true;
begin
  select o.mode into v_mode from notification_policy_overrides o
   where o.profile_id = p_profile and o.type = p_type and o.channel = p_channel;
  if v_mode is null then
    select p.mode into v_mode from notification_policies p
     where p.audience = app.notification_audience_for(p_profile, p_type)
       and p.type = p_type and p.channel = p_channel;
  end if;
  if v_mode is null then v_mode := app.notification_default_mode(p_type, p_channel); end if;
  if v_mode is null then
    v_mode := case when p_channel = 'push' then 'off' else 'opt_out' end;
  end if;

  if p_channel <> 'inapp' then
    v_chan := coalesce(
      (app.attendance_config('notifications.' || p_channel) ->> 'enabled')::boolean, false);
  end if;

  return jsonb_build_object(
    'mode', v_mode,
    'enabled', app.notification_enabled(p_profile, p_type, p_channel),
    'locked', true,
    'channel_enabled', v_chan);
end $$;

-- הגוף מ-0064; הסוג מוצג גם למי שצורף אליו (מסך "ההתראות שלי").
create or replace function my_notification_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := app.profile_id();
begin
  if v_me is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'type', t.key, 'label_he', t.label_he, 'description_he', t.description_he,
      'group_he', t.group_he,
      'channels', jsonb_build_object(
        'inapp', app.notification_cell(v_me, t.key, 'inapp'),
        'email', app.notification_cell(v_me, t.key, 'email'),
        'push',  app.notification_cell(v_me, t.key, 'push')))
      order by t.sort_order, t.key)
    from notification_types t
   where t.is_active
     and app.notification_audience_for(v_me, t.key) = any (t.audiences)
     and (t.required_permission is null or app.has(t.required_permission))
  ), '[]'::jsonb);
end $$;

-- הגוף מ-0064; כך גם "חריגים אישיים" מציג לנמען הנוסף את הסוגים שצורף אליהם.
create or replace function notification_user_settings(p_profile uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require('notifications.manage');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'type', t.key, 'label_he', t.label_he, 'group_he', t.group_he,
      'channels', jsonb_build_object(
        'inapp', app.notification_cell(p_profile, t.key, 'inapp'),
        'email', app.notification_cell(p_profile, t.key, 'email'),
        'push',  app.notification_cell(p_profile, t.key, 'push')))
      order by t.sort_order, t.key)
    from notification_types t
   where t.is_active
     and app.notification_audience_for(p_profile, t.key) = any (t.audiences)
     and (t.required_permission is null
          or p_profile in (select app.profiles_with(t.required_permission)))
  ), '[]'::jsonb);
end $$;

-- ===== 5. המסירה: app.notify מצרף את הנמענים הנוספים ======================

-- הגוף מ-0054 במלואו, בתוספת: (א) שמירה מכפילות לנמען שאינו אדמין בסוג
-- מסומן; (ב) אחרי מסירה לאדמין — מסירה לנמענים הנוספים של הסוג.
create or replace function app.notify(
  p_recipient uuid, p_type text, p_title text, p_body text,
  p_entity_type text default null, p_entity_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id    uuid;
  v_email text;
  v_muted boolean;
  v_extra boolean;
  v_admin boolean;
  r       record;
begin
  if p_recipient is null then return; end if;

  select coalesce(t.extra_recipients, false) into v_extra
    from notification_types t where t.key = p_type;
  v_extra := coalesce(v_extra, false);
  select p.is_admin into v_admin from profiles p where p.id = p_recipient;
  v_admin := coalesce(v_admin, false);

  -- (א) אותה התראה כבר נמסרה לו בטרנזקציה הזאת (דרך אדמין אחר, או ישירות)
  if v_extra and not v_admin and exists (
       select 1 from notifications n
        where n.recipient_id = p_recipient and n.type = p_type
          and n.created_at = now()
          and n.entity_type is not distinct from p_entity_type
          and n.entity_id is not distinct from p_entity_id
          and n.title = p_title and n.body is not distinct from p_body) then
    return;
  end if;

  v_muted := not app.notification_enabled(p_recipient, p_type, 'inapp');

  insert into notifications (recipient_id, type, title, body, entity_type, entity_id, muted, link)
  values (p_recipient, p_type, p_title, p_body, p_entity_type, p_entity_id, v_muted,
          app.notification_link(p_recipient, p_type, p_entity_type, p_entity_id))
  returning id into v_id;

  select p.email into v_email from profiles p
   where p.id = p_recipient and p.is_active and p.deleted_at is null;

  insert into notification_deliveries
    (notification_id, recipient_id, channel, address, subscription_id)
  select v_id, p_recipient, 'email', v_email, null
   where v_email is not null and v_email <> ''
     and app.notification_enabled(p_recipient, p_type, 'email')
  union all
  select v_id, p_recipient, 'push', null, s.id
    from push_subscriptions s
   where s.profile_id = p_recipient
     and app.notification_enabled(p_recipient, p_type, 'push');

  -- (ב) הנמענים הנוספים — רק כשהמסירה היא לאדמין
  if v_extra and v_admin then
    for r in
      select x.profile_id
        from notification_extra_recipients x
        join profiles p on p.id = x.profile_id
       where x.type = p_type
         and p.is_active and p.deleted_at is null
         and not p.is_admin and p.user_kind = 'staff'
         and p.id is distinct from app.profile_id()
    loop
      perform app.notify(r.profile_id, p_type, p_title, p_body, p_entity_type, p_entity_id);
    end loop;
  end if;
end $$;
