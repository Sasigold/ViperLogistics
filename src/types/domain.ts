export type UserKind = 'staff' | 'customer_user' | 'contractor_user'
export type StaffRole = 'worker' | 'driver' | 'team_lead'
export type FieldState = 'visible' | 'hidden' | 'required'
export type PermissionAction = 'view' | 'create' | 'edit' | 'delete'

export type PricingMode = 'manual' | 'auto'

export interface Customer {
  id: string
  name: string
  color: string
  can_create_events: boolean
  contact_name: string | null
  contact_phone: string | null
  contact_email: string | null
  notes: string | null
  /** manual = המחיר מוזן ביד; auto = מחושב ממחשבון התמחור של הלקוח */
  pricing_mode: PricingMode
  /** המחסן שממנו יוצאים למשימות של הלקוח הזה */
  warehouse_id: string | null
  /** האם בורר "בוצע ע"י" (ארקו/וייפר) מופעל אצל הלקוח (0120) */
  performed_by_enabled: boolean
  /** אחוז העמלה על אירוע שחצה את הסף. null = אין עמלה, ולא אפס (0143) */
  commission_pct: number | null
  /** הסכום שאירוע צריך לעבור ממש כדי לזכות בעמלה. 0 = כל אירוע (0143) */
  commission_min_event: number
  /** האם דף האירוע מציע הפקת הצעת מחיר ללקוח הקצה (0170) */
  quote_enabled: boolean
  /** האם מודול "לו״ז מחסן" פתוח ללקוח (0196) */
  warehouse_schedule_enabled: boolean
  /** האם נרשמים תשלומים על האירועים של הלקוח — "הוסף תשלום" ומסך התשלומים (0205) */
  event_payments_enabled: boolean
  is_active: boolean
  deleted_at: string | null
}

/** משפחת קטגוריית הכנסה — מקבעת את שני ה-KPI המסכמים בדשבורד */
export type IncomeFamily = 'furniture' | 'logistics'

export interface IncomeCategory {
  id: string
  name: string
  family: IncomeFamily
  color: string
  sort_order: number
  is_active: boolean
  deleted_at: string | null
  /** מה הקטגוריה מקבלת מסנכרון ViperFlow (0190, 0192, 0212, 0213) */
  viperflow_income_source: ViperflowIncomeSource | null
  /**
   * העמלה בקטגוריה נקבעת ביד, בשקלים, על כל אירוע — וכולה של וייפר (0212/0213,
   * כיסאות ופריטים חופשיים). בלעדיה החלק של וייפר הוא האחוז שבחלוקת הלקוח.
   */
  manual_commission: boolean
  /**
   * הסכום מגיע מ-ViperFlow, ובכל זאת מותר לערוך אותו ביד גם כשהסנכרון רץ —
   * העריכה ננעלת והסנכרון מפסיק לדרוס אותה (0242). רק ההובלות.
   */
  manual_override: boolean
}

export type ViperflowIncomeSource =
  | 'furniture_old'
  | 'furniture_new'
  | 'furniture_chairs'
  | 'furniture_custom'
  | 'trucking'

/** קיום שורה = הקטגוריה מופעלת ללקוח; חלק הלקוח נגזר (100 פחות) */
export interface CustomerIncomeSplit {
  customer_id: string
  category_id: string
  viper_share_pct: number
}

export interface Receipt {
  id: string
  customer_id: string
  amount: number
  received_at: string
  note: string | null
  created_by: string | null
  created_at: string
  deleted_at: string | null
  /** האירוע שהתשלום התקבל עליו (0205). null = תקבול על החשבון השוטף */
  event_id: string | null
  /** אמצעי התשלום (0205). null בתקבולים שנרשמו לפני כן */
  method: PaymentMethod | null
}

/** אמצעי תשלום של תשלום על אירוע (0205) */
export type PaymentMethod = 'cash' | 'other'

/**
 * שורה בפירוט "כמה מגיע" של אירוע (0205): הלוגיסטיקה, או שורת הכנסה עם
 * החלק של וייפר ממנה. ‏`pct` מתחת ל-100 הוא עמלה; ‏`gross` הוא הסכום המלא.
 * חיוב ידני (0207) נושא `charge_id` — לפיו הוא נמחק.
 */
export interface EventPaymentLine {
  key: string
  label: string
  /** החלק של וייפר בשורה — העמלה הידנית כשנקבעה, אחרת האחוז מהסכום */
  amount: number
  gross: number | null
  /** null בשורה שהעמלה עליה ידנית (0212) */
  pct: number | null
  charge_id?: string | null
  note?: string | null
  /** שורת הכנסה (0212): הקטגוריה שלה */
  category_id?: string
  /** העמלה בקטגוריה נקבעת ביד (כיסאות, פריטים חופשיים) */
  manual_commission?: boolean
  /** העמלה שנקבעה ביד, בשקלים; null = טרם נקבעה */
  commission?: number | null
  /** הסכום שהעמלה נקבעה עליו */
  commission_basis?: number | null
  commission_set_at?: string | null
  /** הסכום זז מאז שהעמלה נקבעה — "המפרט השתנה לאחר קביעת העמלה" */
  commission_stale?: boolean
  /** הסכום מגיע מ-ViperFlow והסנכרון רץ — אינו נערך ביד */
  synced?: boolean
  /** הקטגוריה נערכת ביד גם כשהסנכרון רץ (0242) */
  manual_override?: boolean
  /** הסכום נקבע ביד וגובר על ViperFlow (0242) */
  is_manual?: boolean
  /** הסכום שהסנכרון מסר אחרון; null = לא נמסר (0242) */
  synced_amount?: number | null
  manual_set_at?: string | null
}

/** קטגוריה שמופעלת ללקוח, לחלון עריכת הסכומים בכרטיס התשלומים (0212) */
export interface EventIncomeEditCategory {
  id: string
  name: string
  family: IncomeFamily
  amount: number | null
  manual_commission: boolean
  source: ViperflowIncomeSource | null
  /** false = הסכום מסונכרן מ-ViperFlow, והסנכרון לאירוע רץ */
  editable: boolean
  /** הקטגוריה נערכת ביד גם כשהסנכרון רץ (0242) */
  manual_override: boolean
  /** הסכום שמוצג נקבע ביד (0242) */
  is_manual: boolean
  /** הסכום שהסנכרון מסר אחרון (0242) */
  synced_amount: number | null
}

/** תשלום אחד שנרשם על אירוע — תקבול עם `event_id` (0205) */
export interface EventPayment {
  id: string
  amount: number
  received_at: string
  method: PaymentMethod | null
  note: string | null
  created_at: string
  created_by_name: string | null
}

/** מה ש-`event_payment_summary` מחזיר (0205) */
export type EventPaymentSummary =
  | { enabled: false }
  | {
      enabled: true
      cancelled: boolean
      lines: EventPaymentLine[]
      due: number
      paid: number
      balance: number
      payments: EventPayment[]
      can_manage: boolean
      /** `finance.income_edit` — עורך סכומים וקובע עמלה (0212) */
      can_edit_income: boolean
      /** האירוע הגיע מ-ViperFlow; null = לא */
      viperflow: { locked: boolean } | null
      /** null כשאין `can_edit_income` */
      income_categories: EventIncomeEditCategory[] | null
      /** ‏0249: מה שהחישוב אומר — לוגיסטיקה + חלק וייפר מההכנסות + חיובים — גם כשנקבע מחיר סופי.
          חסר מול שרת מלפני 0249. */
      calculated?: number
      /** ‏0249: המחיר הסופי שנקבע ביד; null = אין, ו"מגיע" הוא המחושב */
      final_price?: EventFinalPrice | null
    }

/** המחיר הסופי של אירוע (0249): כמה מגיע לוייפר, כפי שנקבע ביד במקום החישוב */
export interface EventFinalPrice {
  amount: number
  /** הסכום המחושב ברגע הקביעה */
  basis: number
  note: string | null
  set_at: string
  set_by_name: string | null
  /** החישוב זז מאז הקביעה — "החישוב השתנה אחרי שנקבע המחיר הסופי" */
  stale: boolean
}

/** שורה במסך התשלומים — `event_payments_list` (0205) */
export interface EventPaymentRow {
  event_id: string
  event_date: string
  end_client_name: string | null
  event_number: string | null
  customer_id: string
  customer_name: string
  customer_color: string | null
  cancelled: boolean
  logistics: number
  income_share: number
  due: number
  paid: number
  balance: number
  payments_count: number
  last_paid_at: string | null
  /** ‏0249: החישוב; `due` הוא המחיר הסופי כשנקבע. חסרים מול שרת מלפני 0249 */
  calculated?: number
  final_price?: number | null
  /** החישוב זז מאז שנקבע המחיר הסופי */
  final_stale?: boolean
}

/** מה ש-`event_payments_dashboard` מחזיר (0205); null למי שאינו רשאי */
export interface EventPaymentsDashboard {
  due: number
  paid: number
  unpaid: number
  events: number
  paid_events: number
  open_events: number
  /** שמות הלקוחות שבסיכום — כולם, או רק זה שנבחר (0208) */
  customers: string[]
  /** כל הלקוחות שתשלומי אירועים דלוקים אצלם — האפשרויות של הפילטר (0208) */
  customer_options?: EventPaymentsCustomer[]
  months: { month: string; events: number; due: number; paid: number; unpaid: number }[]
  /** ‏0249: סך החישוב בטווח (`due` נספר מול המחירים הסופיים) */
  calculated?: number
  /** ‏0249: אירועים שנקבע להם מחיר סופי — כמה, מה החישוב אמר עליהם, מה נקבע, וההפרש */
  final_events?: number
  final_calculated?: number
  final_total?: number
  final_delta?: number
  /** מתוכם — כמה שהחישוב זז אצלם מאז הקביעה */
  final_stale?: number
}

export interface EventPaymentsCustomer {
  id: string
  name: string
  color: string | null
}

/** תנועה בארנק המזומנים (0207): מזומן שהתקבל על אירוע, או שורה ידנית */
export type CashWalletSource = 'payment' | 'income' | 'expense'

export interface CashWalletEntry {
  id: string
  source: CashWalletSource
  date: string
  /** בסימן: הוצאה שלילית */
  amount: number
  /** היתרה אחרי התנועה */
  running: number
  label: string | null
  note: string | null
  event_id: string | null
  event_name: string | null
  event_number: string | null
  customer_name: string | null
  created_by_name: string | null
  created_at: string
}

/** מה ש-`cash_wallet` מחזיר (0207) */
export interface CashWallet {
  balance: number
  opening: number
  cash_in: number
  income: number
  expenses: number
  closing: number
  can_manage: boolean
  entries: CashWalletEntry[]
}

export interface Contractor {
  id: string
  name: string
  contact_name: string | null
  phone: string | null
  email: string | null
  notes: string | null
  /** מחיר בסיס למשימה. */
  default_task_price: number | null
  /** ברירת מחדל: הסכום שהקבלן מקבל לכל עובד. null = תמחור לפי מחיר-משימה שטוח (0091). */
  price_per_worker: number | null
  /** תוספת קבועה כשהמשימה מתחילה במחסן (0091). */
  warehouse_arrival_surcharge: number | null
  /** מחיר למשימת הובלה בלבד, במקום מחיר הבסיס (0091). */
  transport_only_price: number | null
  /** קנס לאיחור של עובד שסומן למעקב (0091). */
  lateness_penalty: number | null
  /** דקות חסד לפני שאיחור נחשב לקנס (0092). null = 0. */
  lateness_grace_minutes: number | null
  /** קנס לאי-התייצבות של עובד (0091). */
  no_show_penalty: number | null
  is_active: boolean
  deleted_at: string | null
}

/** פירוט חישוב מחיר הקבלן למשימה, מ-task_contractor_terms.price_parts (0093). */
export interface ContractorPriceParts {
  base: number
  surcharge: number
  worker_count: number
  transport: boolean
  late_count: number
  late_penalty_each: number
  noshow_count: number
  noshow_penalty_each: number
  penalty_total: number
}

/**
 * שורה בסיכום המשימות של הקבלן, מ-`contractor_tasks` (0172).
 *
 * שדות הכסף הם `null` כשאין לקורא `portal.view_financials` — או כששורת
 * התמחור עצמה סגורה בפניו (`contractors.view_pricing`). זו ההבחנה שהמסך
 * מצייר: מקף, ולא אפס.
 */
export interface PortalTaskRow {
  task_id: string
  task_date: string
  title: string | null
  task_type_name: string
  status_name: string
  status_color: string
  is_terminal: boolean
  event_id: string | null
  event_date: string | null
  event_number: string | null
  end_client_name: string | null
  customer_name: string | null
  /** המיקום של המשימה, ובהיעדרו זה של האירוע. null גם כשהשדה חסום בהרשאה. */
  location_text: string | null
  worker_count: number
  price: number | null
  price_parts: ContractorPriceParts | null
  paid_at: string | null
  paid_amount: number | null
}

export interface ContractorWorker {
  id: string
  contractor_id: string
  full_name: string
  phone: string | null
  id_number: string | null
  user_id: string | null
  /** האם קנס האיחור של הקבלן חל על העובד הזה (0091). */
  lateness_tracked: boolean
  is_active: boolean
  deleted_at: string | null
  /** תפקידי העובד — ראש צוות ו/או נהג (0121). */
  roles?: StaffRole[]
}

export interface Profile {
  id: string
  user_id: string | null
  user_kind: UserKind
  is_admin: boolean
  full_name: string
  phone: string | null
  email: string | null
  customer_id: string | null
  contractor_id: string | null
  notes: string | null
  is_active: boolean
  deleted_at: string | null
  staff_roles?: { role: StaffRole }[]
}

export interface TaskType {
  id: string
  name: string
  code: string | null
  is_system: boolean
  auto_create_on_event: boolean
  sort_order: number
  is_active: boolean
  deleted_at: string | null
}

export interface ExecutionMethod {
  id: string
  name: string
  sort_order: number
  /** משימה באופן ביצוע זה מתומחרת לקבלן לפי מחיר ההובלה, במקום הבסיס (0092). */
  is_transport_only: boolean
  /** האם משימה באופן ביצוע זה דורשת ראש צוות (0181). ברירת המחדל כן. */
  requires_team_lead: boolean
  is_active: boolean
  deleted_at: string | null
}

/**
 * שורת ההרשאה של אופן ביצוע אצל לקוח (0002), ושלוש ברירות המחדל שעליה (0130):
 * אחת להקמה, אחת לפירוק, ואחת כללית לכל שאר סוגי המשימות.
 */
/** עובד מסגל הלקוח שמבצע בעצמו (0133). */
export interface CustomerWorker {
  id: string
  customer_id: string
  full_name: string
  phone: string | null
  id_number: string | null
  is_active: boolean
  deleted_at: string | null
}

/**
 * חשבון ההתחברות של עובד בסגל הלקוח (0178).
 *
 * ‏`user_id` ריק הוא מצב אמיתי ולא תקלה: שורת פרופיל נולדת ראשונה
 * והכניסה נפתחת אחריה, וכשלון ביניהן משאיר עובד שהמסך יציע לנסות שוב.
 */
export interface CustomerWorkerAccount {
  id: string
  customer_worker_id: string
  email: string | null
  user_id: string | null
  is_active: boolean
}

/**
 * עובד קבלן כפי שהוא משובץ למשימה — התפקיד שהקבלן נתן לו (0121), מאיפה הוא
 * מתחיל, והאם הוא ראש הצוות שגם נוהג (0162).
 */
export interface ContractorWorkerOnTask {
  id: string
  name: string
  contractor_id: string
  work_site?: 'field' | 'warehouse'
  role?: StaffRole | null
  /** ראש צוות של קבלן שהוא גם הנהג (0162). שמור לתפקיד `team_lead`. */
  drives?: boolean
}

/** אותו עובד כפי שהוא משובץ למשימה (0133) — כולל התפקיד והמשאית שלו. */
export interface CustomerWorkerOnTask {
  id: string
  name: string
  work_site?: 'field' | 'warehouse'
  role?: StaffRole | null
  truck_id?: string | null
  truck_name?: string | null
}

/** שורה של `customer_assignable_workers` (0133): שם ומערך התפקידים שהוגדרו. */
export interface AssignableCustomerWorker {
  worker_id: string
  full_name: string
  phone: string | null
  roles: StaffRole[]
  /** ‏0178: האם נפתח לעובד חשבון שבו הוא רואה את המשימות שלו. */
  has_login: boolean
  /** שורת הפרופיל של אותו חשבון, כשיש (0178). */
  profile_id: string | null
}

export interface CustomerExecutionMethodRow {
  execution_method_id: string
  is_default: boolean
  is_default_setup: boolean
  is_default_teardown: boolean
}

/**
 * מחזור החיים של משימה (0063). טיוטה ומתוכנן הם עבודה שעדיין בבנייה — העובד
 * המשובץ אינו רואה אותה בשום מסך ואינו מקבל עליה התראה; משובץ הוא הפרסום.
 */
export type TaskStatusCode = 'draft' | 'planned' | 'assigned'

export interface Status {
  id: string
  entity: 'task' | 'event'
  /** זהות יציבה לסטטוסי מערכת — השם ניתן לשינוי בהגדרות, הקוד לא. סטטוס
   *  שנוצר ידנית מחזיק null, ואין לו משמעות מיוחדת למסכים. */
  code: string | null
  name: string
  color: string
  sort_order: number
  is_default: boolean
  is_terminal: boolean
  is_active: boolean
  deleted_at: string | null
}

export interface Truck {
  id: string
  name: string
  plate_number: string | null
  notes: string | null
  is_active: boolean
  deleted_at: string | null
}

/* ===== צי הרכב (0089) =====================================================
 *
 * `Truck` שלמעלה היא שורת השיגור — מה שנבחר ב-dropdown של משימה. `Vehicle`
 * הוא הנכס המנוהל: מסמכים, תוקף, בעלות, נהג וכרטיס דלק. הקישור ביניהם הוא
 * `Vehicle.truck_id`, אופציונלי ו-1:1, והרכב הוא מקור האמת למספר הרישוי.
 */

export type VehicleCategory = 'truck' | 'van' | 'car' | 'trailer' | 'forklift' | 'other'
export type VehicleOwnership = 'owned' | 'leasing' | 'rental'
export type VehicleStatus = 'active' | 'in_garage' | 'inactive' | 'sold'
export type VehicleFuelType = 'diesel' | 'gasoline' | 'electric' | 'hybrid' | 'lpg'
export type VehicleGearbox = 'manual' | 'automatic'

export interface Vehicle {
  id: string
  plate_number: string
  name: string
  truck_id: string | null
  make: string | null
  model: string | null
  model_year: number | null
  vin: string | null
  engine_number: string | null
  color: string | null
  category: VehicleCategory
  license_class: string | null
  fuel_type: VehicleFuelType | null
  gearbox: VehicleGearbox | null
  seats: number | null
  gross_weight_kg: number | null
  payload_kg: number | null
  ownership: VehicleOwnership
  leasing_company: string | null
  leasing_monthly_cost: number | null
  leasing_end_date: string | null
  purchase_date: string | null
  purchase_price: number | null
  odometer_km: number | null
  odometer_read_at: string | null
  status: VehicleStatus
  /** נגזרים מטבלת ההצמדות ואינם ניתנים לכתיבה ישירה — ראו 0089 §5. */
  current_driver_id: string | null
  current_driver_name: string | null
  notes: string | null
  /** קוד הרכב (קודן / אימובילייזר) — 0240. */
  vehicle_code: string | null
  insurance_company: string | null
  insurance_policy_number: string | null
  insurance_coverage: VehicleInsuranceCoverage | null
  insurance_agent: string | null
  insurance_agent_phone: string | null
  /** הגיל המינימלי של נהג לפי הפוליסה. */
  insurance_min_driver_age: number | null
  /** הוותק המינימלי בשנים מהוצאת הרישיון הראשון. */
  insurance_min_license_years: number | null
  insurance_notes: string | null
  /** מזהה המכשיר ב-Traccar של וייפר פליט; null = לא מקושר לאיתור (0246). */
  fleet_device_id: number | null
  /** אין `is_active` — `status` הוא התשובה היחידה על זמינות (0089 §2). */
  deleted_at: string | null
}

/* ===== מיקום מוייפר פליט (0246) — נקרא חי דרך `fleet-locations`, לא נשמר ===== */

/** למה אין מיקום: מחוץ לשעות העבודה של הצי, או שהנהג במצב פרטי. */
export type FleetHiddenReason = 'hours' | 'private'

/** רכב בוייפר פליט שאפשר לקשר אליו (יש לו מכשיר). */
export interface FleetLinkableVehicle {
  traccar_device_id: number
  name: string | null
  plate_number: string | null
  status: string | null
}

/** רכב מקושר שמותר לי לראות את מיקומו — `fleet_location_targets` (0246), מהמסד שלנו בלבד. */
export interface FleetLocationTarget {
  vehicle_id: string
  fleet_device_id: number
  name: string
  plate_number: string
  current_driver_id: string | null
  /** הנהג הקבוע כשהוא עובד קבלן (0248) — `contractor_workers.id`. */
  current_contractor_worker_id: string | null
  current_driver_name: string | null
}

/** `app_settings['fleet.departure_alert']` (0247, 0248). */
export interface FleetDepartureSettings {
  enabled: boolean
  minutes_before: number
  min_meters: number
  lookback_minutes: number
  /** אנשי צוות שמקבלים את ההתראה בנוסף למנהלי המערכת (0248). */
  recipients: string[]
  /** מכמה שעות לפני המשימה סימן הרכב מופיע בלו״ז (0248). */
  board_hours_before: number
}

export type FleetDepartureStatus = 'ok' | 'alerted' | 'moved_late' | 'never_moved'

/** שורה ב-`fleet_departure_checks` (0247) — קריאה למנהלים בלבד. */
export interface FleetDepartureCheck {
  id: string
  /** אחד מהשניים: איש צוות או עובד קבלן (0248). */
  profile_id: string | null
  contractor_worker_id: string | null
  vehicle_id: string
  shift_start: string
  work_site: 'warehouse' | 'field'
  first_task_id: string | null
  since: string
  status: FleetDepartureStatus
  checked_at: string
  alerted_at: string | null
  first_moved_at: string | null
  last_report_at: string | null
  reports_since: number | null
  profile: { full_name: string } | null
  contractor_worker: { full_name: string } | null
  vehicle: { name: string; plate_number: string | null } | null
}

export interface FleetPosition {
  latitude: number
  longitude: number
  speed_kmh: number | null
  course: number | null
  address: string | null
  fix_time: string | null
  ignition: boolean | null
  motion: boolean | null
}

export interface FleetLiveVehicle {
  vehicle_id: string
  fleet_device_id: number
  name: string
  plate_number: string
  current_driver_id: string | null
  current_driver_name: string | null
  /** online / offline / unknown — של המכשיר ב-Traccar */
  status: string
  last_update: string | null
  hidden: FleetHiddenReason | null
  position: FleetPosition | null
}

export interface FleetTrip {
  start_time: string | null
  end_time: string | null
  distance_m: number | null
  duration_s: number | null
  max_speed_kmh: number | null
  average_speed_kmh: number | null
  start_address: string | null
  end_address: string | null
  start_latitude: number | null
  start_longitude: number | null
  end_latitude: number | null
  end_longitude: number | null
  /** נסיעה שנגעה בזמן מוסתר שומרת זמנים ומרחק ומאבדת את המקומות. */
  hidden: FleetHiddenReason | null
}

export interface FleetRoutePoint {
  latitude: number
  longitude: number
  speed_kmh: number | null
  fix_time: string | null
}

export interface FleetRoute {
  vehicle_id: string
  from: string
  to: string
  points: FleetRoutePoint[]
  /** נקודות שהוסתרו (פרטיות), והמרחק שלהן במטרים */
  hidden_points: number
  hidden_distance_m: number | null
}

export interface FleetTrips {
  vehicle_id: string
  from: string
  to: string
  trips: FleetTrip[]
}

export type VehicleInsuranceCoverage = 'comprehensive' | 'third_party' | 'mandatory_only'

/** רישיון הנהיגה של נהג — שורה חיה אחת לכל פרופיל (0240). */
export interface DriverLicense {
  id: string
  profile_id: string
  license_number: string | null
  license_classes: string | null
  /** הוצאת הרישיון הראשון — ממנו נגזר הוותק. */
  first_issued_at: string | null
  expires_at: string | null
  birth_date: string | null
  storage_path: string | null
  file_name: string | null
  mime_type: string | null
  size_bytes: number | null
  note: string | null
  deleted_at: string | null
}

export interface VehicleDocumentKind {
  id: string
  key: string
  name: string
  default_valid_months: number | null
  alert_days: number
  is_required: boolean
  sort_order: number
  is_active: boolean
  deleted_at: string | null
}

export interface VehicleDocument {
  id: string
  vehicle_id: string
  kind_id: string
  document_number: string | null
  issued_at: string | null
  expires_at: string | null
  cost: number | null
  issuer: string | null
  note: string | null
  storage_path: string | null
  file_name: string | null
  mime_type: string | null
  size_bytes: number | null
  created_by: string | null
  creator_name: string | null
  created_at: string
  deleted_at: string | null
}

/** מצב התוקף כפי שהשרת מחשב אותו — `vehicle_document_status` (0089 §4). */
export type VehicleDocumentState = 'valid' | 'expiring' | 'expired' | 'no_expiry'

export interface VehicleDocumentStatus extends VehicleDocument {
  kind_key: string
  kind_name: string
  alert_days: number
  is_required: boolean
  status: VehicleDocumentState
  /** ימים עד הפקיעה. שלילי = פג. null כשאין תאריך פקיעה. */
  days_left: number | null
}

/** עובד קבלן שאפשר להצמיד לרכב כנהג (`vehicle_driver_candidates`, 0248). */
export interface ContractorDriverCandidate {
  contractor_worker_id: string
  full_name: string
  contractor_name: string
  has_login: boolean
}

export interface VehicleDriverAssignment {
  id: string
  vehicle_id: string
  /** אחד מהשניים: איש צוות או עובד קבלן (0248). */
  profile_id: string | null
  contractor_worker_id: string | null
  driver_name: string | null
  from_date: string
  /** null = ההצמדה הפעילה. יש לכל היותר אחת כזו לרכב. */
  to_date: string | null
  note: string | null
  creator_name: string | null
  deleted_at: string | null
}

export interface VehicleFuelCard {
  id: string
  vehicle_id: string
  provider: string | null
  card_number: string | null
  pin_code: string | null
  valid_until: string | null
  note: string | null
  deleted_at: string | null
}

/** מה ש-`fleet_expiry_summary()` מחזיר. */
export interface FleetExpirySummary {
  vehicles: number
  valid: number
  expiring: number
  expired: number
  missing_required: number
}

export interface Supplier {
  id: string
  customer_id: string
  name: string
  phone: string | null
  address: string | null
  notes: string | null
  is_active: boolean
  deleted_at: string | null
}

/** The shape a custom field takes in the event form. */
export type CustomFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'time'
  | 'select'
  | 'checkbox'

/** A value a custom field can hold — see `app.event_custom_patch`. */
export type CustomFieldValue = string | number | boolean | null

export interface FormField {
  field_key: string
  label_he: string
  sort_order: number
  /** null for the fixed system fields; a customer id for one they defined */
  customer_id: string | null
  field_type: CustomFieldType
  /** 'select' only — the values the field offers */
  options: string[]
  deleted_at: string | null
}

export interface CustomerFormField {
  customer_id: string
  field_key: string
  state: FieldState
}

/** Per-user narrowing on top of CustomerFormField — see app.form_config. */
export interface UserFormField {
  profile_id: string
  field_key: string
  state: FieldState
}

/**
 * מה שלקוח עושה עם שדה בלו״ז (0109).
 *
 * שלוש מדרגות ולא שתיים: "נראה" אינו "ניתן לעריכה", וזו בדיוק ההבחנה
 * שמנהל המערכת מבקש לעשות — להראות ללקוח את השעות בלי לתת לו להזיז אותן.
 */
export type BoardFieldState = 'hidden' | 'visible' | 'editable'

/** שורה בקטלוג שדות הלו״ז — מזינה את מסך "שדות הלו״ז" בכרטיס הלקוח. */
export interface BoardFieldDef {
  field_key: string
  label_he: string
  /** העמודה ב-tasks שהשדה כותב. null = לקריאה, נגזר, או נכתב לטבלה אחרת. */
  column_name: string | null
  sort_order: number
}

export interface CustomerBoardField {
  customer_id: string
  field_key: string
  state: BoardFieldState
}

/**
 * המשאיות שזמינות ללקוח מסוים בלו״ז (0116).
 *
 * רשימה ריקה אינה "אין משאיות" אלא **אין הגבלה** — בדיוק כמו `board_config`
 * שחוזרת ריקה לאיש צוות. המשרד קובע אותה; הלקוח משבץ מתוכה בלבד, והשרת
 * אוכף זאת ב-`app.enforce_customer_trucks` ולא רק הבורר שבמסך.
 */
export interface CustomerTruck {
  customer_id: string
  truck_id: string
}

export interface EventRow {
  id: string
  customer_id: string
  end_client_name: string | null
  event_number: string | null
  event_date: string
  location_text: string | null
  location_provider: string | null
  location_place_id: string | null
  location_lat: number | null
  location_lng: number | null
  location_notes: string | null
  volume_m: number | null
  truck_count: number | null
  notes: string | null
  status_id: string | null
  no_parking: boolean
  porterage: boolean
  supplier_pickup: boolean
  /** מתי מנהל המערכת אישר את האירוע לביצוע (0109). null = לא אושר. */
  approved_at: string | null
  approved_by: string | null
  /** values of this customer's custom form fields, keyed by field_key */
  custom_fields: Record<string, CustomFieldValue>
  created_by: string | null
  deleted_at: string | null
  customers?: {
    name: string
    color: string
    performed_by_enabled?: boolean
    quote_enabled?: boolean
    event_payments_enabled?: boolean
    warehouse_schedule_enabled?: boolean
  }
  statuses?: { name: string; color: string } | null
}

export type EventActivityKind =
  | 'created'
  | 'changed'
  | 'note'
  | 'deleted'
  | 'restored'
  | 'task_added'
  | 'task_removed'
  | 'spec_added'
  | 'spec_removed'
  | 'customer_signed'
  | 'price_addon_added'
  | 'price_addon_removed'
  | 'quote_sent'
  | 'synced'
  | 'sync_locked'
  | 'sync_unlocked'

/**
 * A line of an event's activity log, as `event_activity_feed` returns it: a
 * tracked field the database saw move, or free text somebody wrote.
 */
export interface EventActivity {
  id: number
  event_id: string
  kind: EventActivityKind
  actor_profile_id: string | null
  actor_name: string | null
  /** 'changed' rows only — matches field_registry where an entry exists */
  field_key: string | null
  field_label: string | null
  old_value: string | null
  new_value: string | null
  /** free text: 'note' rows, and the description of a task that came or went */
  note: string | null
  created_at: string
}

/**
 * גרסה אחת של מפרט האירוע — קובץ שהועלה ל-bucket‏ `event-specs`, או קישור
 * למסמך חיצוני. `version` נקבע בשרת (0077) ולא נשלח מכאן, והגרסה הפעילה היא
 * הגבוהה מביניהן: אין דגל `is_current` שיכול לסתור את המספור.
 */
export interface EventSpec {
  id: string
  event_id: string
  version: number
  source: 'file' | 'link'
  /** source='file' — הנתיב בתוך הדלי, '<event_id>/<uuid>.<ext>' */
  storage_path: string | null
  file_name: string | null
  mime_type: string | null
  size_bytes: number | null
  /** source='link' */
  url: string | null
  title: string | null
  note: string | null
  uploaded_by: string | null
  uploader_name: string | null
  created_at: string
  deleted_at: string | null
}

/**
 * שורה אחת מההזמנה ב-ViperFlow (0176).
 *
 * **אין כאן מחיר, ולא במקרה.** לטבלה במסד אין עמודת מחיר, והכסף מנוקה
 * בפונקציית הקצה לפני שהמעטפה נשמרת — הטיפוס הזה הוא בדיוק מה שקיים, ולא
 * גרסה מצונזרת של משהו רחב יותר.
 */
export interface ViperflowOrderItem {
  id: string
  event_id: string
  connection_id: string
  external_item_id: string | null
  parent_external_item_id: string | null
  /** `product` — ריהוט ומוצר חופשי; `worker` — סידור ואיסוף; `truck` — הובלה */
  line_type: string
  name: string
  quantity: number
  spare_quantity: number
  is_component: boolean
  /** `mandatory` | `optional` | `choice_group` | `combination` */
  component_type: string | null
  is_custom: boolean
  /** הבחירות של הפריט, בשמות בלבד: [{"group":"מפה","value":"מפה לבנה"}] */
  options: { group: string | null; value: string | null }[]
  notes: string | null
  position: number
  synced_at: string
}

export type ViperflowLogisticsPriceSource = 'none' | 'crew'

/**
 * שורת מפרט שנמשכה חיה מה-API של ViperFlow (0187, `viperflow-spec`).
 *
 * זו אינה `ViperflowOrderItem` עם שדה נוסף אלא טיפוס אחר, כי היא מתארת דבר
 * אחר: לא "מה נשמר אצלנו" אלא "מה שההזמנה אומרת ברגע זה". אין כאן רכיבים —
 * הם מקופלים אל תוך האב כמו בתעודת משלוח — ואין כאן מחיר, כמו בכל מקום שבו
 * רשימת הריהוט מופיעה (0176 §2).
 */
export interface ViperflowSpecLine {
  id: string
  name: string
  quantity: number
  spare_quantity: number
  notes: string | null
  is_custom: boolean
  /** הבחירות כטקסט מוכן לתצוגה: "מפה: מפה לבנה" */
  options: string[]
  /** תמונת הפריט מהקטלוג של ViperFlow. אינה נשמרת אצלנו — נקראת בכל פתיחה. */
  image_url: string | null
}

export interface ViperflowSpec {
  order_number: string | null
  last_synced_at: string | null
  fetched_at: string
  /** ההזמנה ארוכה מהתקרה שהפונקציה מחזירה */
  truncated: boolean
  workers: number | null
  trucks: number | null
  lines: ViperflowSpecLine[]
}

/** הקישור בין אירוע אצלנו להזמנה ב-ViperFlow (0177 §7). */
export interface ViperflowEventLink {
  event_id: string
  connection_id: string
  order_id: string
  order_number: string | null
  order_status: string | null
  last_synced_at: string
  /**
   * שם החיבור — null למי שאין לו `integrations.view`. ה-view מצרף את טבלת
   * החיבורים ב-`left join` במכוון (0177 §7): העובדות על האירוע שייכות למי
   * שהאירוע נפתח לו, ושם החיבור הוא של המשרד.
   */
  connection_label: string | null
  /** כמה שורות ריהוט (ללא רכיבים) יש בהזמנה — המונה שעל הכפתור */
  furniture_lines: number
  /** כמות המשאיות שהוזמנה, לפי רשימת שמות ההובלה של החיבור (0193) */
  truck_quantity: number | null
  /** כמות העובדים שהוזמנה, לפי רשימת שמות הצוות של החיבור (0193) */
  worker_quantity: number | null
  /**
   * מתי נעצר הסנכרון לאירוע (0204). כל עוד מלא, שום משלוח מ-ViperFlow אינו
   * מוחל על האירוע, והמפרט מוצג ממה שנשמר ולא נמשך חי.
   */
  sync_locked_at: string | null
}

/** שורה אחת ממה ש-`viperflow_connection_status()` מחזיר (0176 §6). */
export interface ViperflowConnectionStatus {
  id: string
  label: string
  customer_id: string
  customer_name: string
  api_base_url: string
  is_active: boolean
  /** עד מתי הסנכרון היזום כבר סרק. null = טרם רץ. */
  synced_through: string | null
  notes: string | null
  /**
   * האם מחיר ההקמה והפירוק מסונכרן (0187, 0192): ‏`crew` — מסכום שורות
   * הצוות, מחצית לכל משימה; `none` — אינו מסונכרן.
   */
  logistics_price_source: ViperflowLogisticsPriceSource
  /** שמות שורות ההובלה — כמות המשאיות וסעיף "הובלות" (0192) */
  trucking_line_names: string[]
  /** שמות שורות הצוות — כמות העובדים ומחיר ההקמה והפירוק (0192) */
  crew_line_names: string[]
  /**
   * קטגוריות הקטלוג (וכל תת-קטגוריה שלהן) שנספרות ככיסאות — יוצאות מריהוט
   * ישן/חדש ונכתבות לקטגוריית ההכנסה "כיסאות" (0212). ריק = אין פיצול.
   */
  chairs_category_names: string[]
  linked_events: number
  last_event_at: string | null
  received_24h: number
  failed_open: number
}

/** משלוח אחד שנכנס מ-ViperFlow (0176 §4.3). ה-payload אינו נקרא במסך. */
export interface ViperflowDelivery {
  id: string
  connection_id: string | null
  event_id: string
  delivery_id: string | null
  event_type: string
  attempt: number | null
  origin: string | null
  entity_id: string | null
  occurred_at: string | null
  received_at: string
  processed_at: string | null
  status: 'received' | 'processed' | 'ignored' | 'failed'
  reason: string | null
  event_row_id: string | null
}

/**
 * הצעת מחיר שהופקה לאירוע ונשלחה ללקוח הקצה (0170).
 *
 * ‏`document_number` הוא צילום של `events.event_number` ואינו משתנה בין
 * הגרסאות — הוא מה שמודפס על הנייר. ‏`version` הוא ההיסטוריה הפנימית,
 * נקבע בשרת תחת נעילה פר-אירוע, ואינו מופיע במסמך. ‏`lines` הוא צילום של
 * מה שהודפס: מחיר שישתנה מחר לא ישכתב הצעה שכבר יצאה.
 */
export interface EventQuote {
  id: string
  event_id: string
  version: number
  document_number: string
  storage_path: string
  file_name: string
  size_bytes: number | null
  lines: { kind: string; label: string; when_text: string; amount: number }[]
  subtotal: number
  vat_pct: number
  vat_amount: number
  total: number
  payment_terms: string | null
  notes: string | null
  issued_by: string | null
  issuer_name: string | null
  /** ‏null = הופקה ולא נשלחה. הכתיבה חד-פעמית, ומדליקה את שורת היומן. */
  sent_at: string | null
  created_at: string
  deleted_at: string | null
}

/**
 * חתימת לקוח על האירוע (0107) — שם החותם והחתימה עצמה כ-data URL. רשומה קבועה:
 * החתמה חוזרת אינה דורסת אלא מוסיפה שורה, והאחרונה לפי `created_at` היא הפעילה.
 * זהות המחתים (`signed_by`) נכפית מהשרת.
 */
/**
 * הקישור לביצוע משימת ההקמה/הפירוק ב-ViperFlow (0243), כפי שה-webhook מסר
 * אותו. RLS מחזירה שורה רק לראש הצוות של המשימה ולמי שמחזיק
 * `events.viperflow_task_link`.
 */
export interface ViperflowTaskLink {
  task_id: string
  event_id: string
  kind: 'setup' | 'teardown'
  field_task_id: string | null
  /** הסטטוס ב-ViperFlow: pending | in_progress | completed */
  field_status: string | null
  url: string
  updated_at: string
}

export interface EventSignature {
  id: string
  event_id: string
  /** שם הלקוח כפי שהוקלד בעת ההחתמה */
  signer_name: string
  /** data URL של תמונת החתימה (PNG מקנבס) */
  signature_data: string
  /** מי החתים בפועל — ראש הצוות, הלקוח, או מנהל המערכת */
  signed_by: string | null
  signed_by_name: string | null
  created_at: string
}

export interface TaskRow {
  id: string
  event_id: string | null
  customer_id: string | null
  task_type_id: string
  title: string | null
  task_date: string
  onsite_start_time: string | null
  warehouse_start_time: string | null
  hours_count: number | null
  onsite_end_time: string | null
  worker_count: number
  execution_method_id: string | null
  truck_id: string | null
  truck_ids: string[] | null
  truck_free_text: string | null
  notes: string | null
  status_id: string
  contractor_id: string | null
  location_text: string | null
  /** דריסה של זמן הנסיעה. null = לפי אזור הגיאופנס של מיקום האירוע. */
  travel_hours: number | null
  /** דריסה של "נדרש ראש צוות". null = לפי הקבוע במחשבון. */
  requires_team_lead: boolean | null
  /** מאיזה מחסן יוצאים. null = לפי המחסן הקרוב ביותר בעת ההחתמה. */
  warehouse_id: string | null
  /**
   * המשימה לא תופיע בלו״ז העבודה (0188). ‏`board.hide_task` הוא המפתח,
   * והיא ממשיכה להופיע בכל מסך אחר — זה מסנן של מסך אחד ולא הסתרה של עבודה.
   */
  hidden_on_board: boolean
  updated_at: string
  deleted_at: string | null
}

/** The auto-created הקמה/פירוק task, as read back into the event form. */
export interface EventAutoTask {
  id: string
  task_date: string
  onsite_start_time: string | null
  hours_count: number | null
  worker_count: number
  execution_method_id: string | null
  /** null גם כשקיים מחיר, אם למשתמש אין pricing.view */
  price: number | null
  /** וייפר או ארקו (0120). הטופס טוען אותו כדי שעריכה לא תדרוס אותו. */
  performed_by: PerformedBy | null
  task_types: { code: 'setup' | 'teardown' }
}

export interface AssignmentPerson {
  profile_id: string
  name: string
  truck_id?: string | null
  truck_name?: string | null
  /** מהיכן הוא מתחיל — קובע את שעת ההתחלה של המשמרת שלו */
  work_site?: 'field' | 'warehouse'
}

/**
 * שורת terms של קבלן במשימה (0096). משימה יכולה לשאת כמה כאלה — אחת לכל קבלן
 * שהואצל אליו — כל אחת עם המחיר, התעריף-לעובד, כמות העובדים ונקודת ההתחלה שלה.
 */
export interface TaskContractorTerms {
  task_id: string
  contractor_id: string
  price: number | null
  price_per_worker: number | null
  contractor_worker_count: number | null
  work_site: WorkSite
  paid_at: string | null
  paid_amount: number | null
  price_parts: ContractorPriceParts | null
  /**
   * המחיר הוקלד ידנית והמנוע אינו נוגע בו (0155). כשהוא דלוק `price_parts`
   * ריק — מספר שהוקלד אינו מורכב מבסיס, תוספת וקנסות.
   */
  price_is_manual: boolean
  created_at: string
}

/** תמצית שורת terms כפי ש-work_board_view מרכיב אותה ל-contractor_list. */
export interface TaskContractorTermsSummary {
  contractor_id: string
  name: string
  /** null כשלמשתמש אין contractors.view_pricing. */
  price: number | null
  price_per_worker: number | null
  work_site: WorkSite | null
  worker_count: number | null
}

export interface WorkBoardRow {
  id: string
  event_id: string | null
  customer_id: string | null
  customer_name: string | null
  customer_color: string | null
  end_client_name: string | null
  event_number: string | null
  location_text: string | null
  volume_m: number | null
  event_truck_count: number | null
  task_type_id: string
  task_type_name: string
  task_type_code: string | null
  title: string | null
  task_date: string
  warehouse_start_time: string | null
  onsite_start_time: string | null
  onsite_end_time: string | null
  hours_count: number | null
  worker_count: number
  execution_method_id: string | null
  execution_method_name: string | null
  truck_id: string | null
  truck_name: string | null
  truck_free_text: string | null
  /** כל המשאיות של המשימה, לפי סדר. הראשונה היא גם `truck_id`. */
  truck_ids: string[] | null
  truck_list: { id: string; name: string }[] | null
  /** האירוע שהמשימה שייכת לו בוטל — הלוח משמיט אותה */
  event_is_cancelled: boolean
  /** המשימה סומנה "לא בלו״ז" (0188). הלוח משמיט אותה אלא בפילטר "מוסתרות". */
  hidden_on_board: boolean
  notes: string | null
  status_id: string
  status_name: string
  status_color: string
  status_is_terminal: boolean
  /**
   * הזהות היציבה של הסטטוס — 'draft' | 'planned' | 'assigned' (0063). השם
   * ניתן לעריכה בהגדרות, ולכן כל החלטה שנשענת על הסטטוס נשענת על זה.
   * null בסטטוס שנוצר ידנית.
   */
  status_code: TaskStatusCode | null
  contractor_id: string | null
  contractor_name: string | null
  updated_at: string
  team_lead_id: string | null
  team_lead_name: string | null
  /**
   * מאיפה הגיע ראש הצוות (0128, 0134): שיבוץ פנימי, עובד של קבלן, או עובד
   * מסגל הלקוח שמבצע בעצמו. ‏null כשאין ראש צוות, וסדר ההכרעה הוא סדר
   * המנייה — שיבוץ פנימי גובר.
   */
  team_lead_kind: 'staff' | 'contractor' | 'customer' | null
  /**
   * ראש הצוות, כמו כל משובץ אחר (0162): מאיפה הוא מתחיל, אם הוא גם נוהג,
   * ובאיזו משאית. עד 0162 השורה החזירה ממנו שם ומזהה בלבד, ולכן תא ראש
   * הצוות היה התא היחיד בלו״ז שלא ידע לומר את מה שהוא אומר על כל השאר.
   * ‏null כשאין ראש צוות.
   */
  team_lead_work_site: WorkSite | null
  team_lead_drives: boolean | null
  team_lead_truck_name: string | null
  workers: AssignmentPerson[] | null
  drivers: AssignmentPerson[] | null
  contractor_worker_list: ContractorWorkerOnTask[] | null
  /** סגל הלקוח שמבצע בעצמו, על המשימה (0134). */
  customer_worker_list: CustomerWorkerOnTask[] | null
  /**
   * האם ללקוח של השורה יש סגל משלו (0140).
   *
   * מ-0140 הסגל הזה משובץ גם למשימות שוייפר מבצעת, ולכן התא נפתח לפי הדגל
   * של הלקוח ולא לפי `performed_by` של המשימה.
   */
  customer_self_performing: boolean
  /** null גם כשקיים מחיר, אם למשתמש אין pricing.view — הקבלן תמיד כאן. */
  customer_price: number | null
  price_is_manual: boolean | null
  price_breakdown: PriceBreakdown | null
  /**
   * התשלום לקבלן על המשימה. null למי שאין לו contractors.view_pricing (0091).
   * לקורא-קבלן זהו המחיר שלו; למשרד — סכום כל הקבלנים במשימה (0096).
   */
  contractor_price: number | null
  /**
   * המחיר הראשי — נקודת ההתחלה, התעריף-לעובד, וכמות העובדים — של הקבלן ה"נראה"
   * (הקבלן עצמו לקורא-קבלן, אחרת הראשי). הפירוט המלא לכל הקבלנים ב-contractor_list.
   */
  contractor_price_per_worker: number | null
  /** נקודת ההתחלה שהמשרד קבע לקבלן; חלה על עובדיו (0091). */
  contractor_work_site: 'field' | 'warehouse' | null
  /** כמה עובדים הקבלן צריך להביא (0095). */
  contractor_worker_count: number | null
  /** כל הקבלנים המואצלים למשימה (0096). ריק/‏null כשאין קבלן. */
  contractor_list: TaskContractorTermsSummary[] | null
  travel_hours: number | null
  requires_team_lead: boolean | null
  /** מי מבצע את המשימה — 'viper' (ברירת מחדל) או 'arko' (0120). */
  performed_by: PerformedBy
  /**
   * ‏0147: באירוע של השורה יש איסוף מספקים. ‏null כשהשדה חסום לקורא
   * (`app.can_view_field('event','supplier_pickup')`).
   */
  supplier_pickup: boolean | null
  /**
   * שמות הספקים לאיסוף, לפי א״ב. ‏null כשאין איסוף, וגם כשלקורא אין הרשאה
   * לקרוא את קטלוג הספקים — הדגל עדיין דלוק, וההערה מוצגת בלי שמות.
   */
  supplier_names: string[] | null
}

export type PerformedBy = 'viper' | 'arko'

/**
 * אישור משימה לביצוע (0244). null = ממתין; `declined` = וייפר לא אישרה,
 * והמשימה עברה לביצוע ארקו (`performed_by = 'arko'`).
 */
export type TaskApproval = 'approved' | 'declined' | null

/**
 * מה שדרוש כדי לשאול "האם המשימה הזו היא שלי לבצע" (0179).
 *
 * שתי עמודות ולא שורה שלמה, כדי שאותה שאלה תישאל מכל מקום שבו יושבת
 * משימה — שורת לו״ז, כרטיס או שורת דף אירוע — ולא רק מהלו״ז.
 */
export interface TaskPerformance {
  customer_id: string | null
  performed_by: PerformedBy | null
}

/* ===== תמחור ============================================================== */

/**
 * שני מודלים, כי לתמחור אירועים יש שתי צורות שונות באמת:
 *   worker_hours — שעות × תעריף ⇒ מחיר לעובד, × כמות עובדים, + תוספות ומקדמים.
 *                  זו הצורה של הקמה/פירוק.
 *   line_items   — סכום שורות בלתי תלויות. כרטיס תעריפים לפי קוב או משאית.
 * הטיפוסים כאן חייבים להישאר תואמים ל-app.price_calc במיגרציה 0017 — היא
 * המבצעת, וזה רק החוזה מולה.
 */
export type PricingModel = 'worker_hours' | 'line_items'

export type PriceCondOp =
  | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte'
  | 'in' | 'not_in' | 'is_true' | 'is_false' | 'between'

export interface PriceTest {
  field: string
  op: PriceCondOp
  value?: unknown
}
/** null או אובייקט ריק = תמיד אמת. */
export type PriceCond = { all: PriceTest[] } | { any: PriceTest[] } | PriceTest | null

/** רכיב זמן במודל worker_hours. */
export interface PricingHourComponent {
  id: string
  label: string
  kind: 'const' | 'input' | 'stepped'
  /** const */
  hours?: number
  /** input — שם משתנה, עם מכפיל (למשל נסיעה ×2 להלוך-חזור) */
  input?: string
  multiplier?: number
  /** stepped — "הראשון שעה, כל נוסף חצי שעה" */
  first?: number
  each_additional?: number
  when?: PriceCond
  enabled?: boolean
}

export interface PricingWorkerAdjustment {
  id: string
  label: string
  /** ברירת מחדל fixed — כך נקראת גם תוספת ישנה שנשמרה בלי השדה */
  kind?: 'fixed' | 'per_unit'
  /** fixed — כמות העובדים; per_unit — כמות העובדים לכל יחידה */
  add: number
  /** per_unit — נתון הכמות, למשל truck_count */
  input?: string
  /** per_unit — חצי עובד אינו אדם, וכאן נקבע לאן מעגלים */
  rounding?: 'none' | 'up' | 'down' | 'nearest'
  when?: PriceCond
}

/** תוספת שמתווספת אחרי ההכפלה בכמות העובדים. */
export interface PricingAfterWorkers {
  id: string
  label: string
  kind: 'fixed' | 'per_worker' | 'percent' | 'var'
  amount?: number
  /** per_worker — לפי העובדים המקוריים או לפי אלה שיוצאים בפועל */
  workers_basis?: 'base' | 'effective'
  input?: string
  multiplier?: number
  when?: PriceCond
}

export interface PricingTier {
  up_to: number | null
  amount?: number
  rate?: number
}

/** רכיב במודל line_items. */
export interface PricingComponent {
  id: string
  label: string
  kind: 'fixed' | 'per_unit' | 'tiered' | 'surcharge' | 'var'
  amount?: number
  input?: string
  rate?: number
  multiplier?: number
  included_units?: number
  min_units?: number
  max_units?: number
  mode?: 'flat' | 'progressive'
  tiers?: PricingTier[]
  amount_kind?: 'fixed' | 'percent'
  when?: PriceCond
  enabled?: boolean
}

export interface PricingMultiplier {
  id: string
  label: string
  factor: number
  when?: PriceCond
  enabled?: boolean
}

export interface PricingConfig {
  version: number
  model: PricingModel
  /** ערכי בסיס למשתנים שאין להם שדה — הפסקה, ספייר, "נדרש ראש צוות" */
  constants?: Record<string, unknown>
  /* worker_hours */
  hour_rate?: number
  per_worker_fee?: number
  /** רצפת שעות לחיוב: סכום רכיבי הזמן מושלם אליה אם יצא נמוך ממנה */
  min_hours?: number | null
  hours?: PricingHourComponent[]
  workers?: { input: string; adjustments?: PricingWorkerAdjustment[] }
  after_workers?: PricingAfterWorkers[]
  /* line_items */
  components?: PricingComponent[]
  /* משותף */
  multipliers?: PricingMultiplier[]
  discount?: { kind: 'fixed' | 'percent'; amount: number; label?: string } | null
  min_price?: number | null
  max_price?: number | null
  rounding?: { mode: 'nearest' | 'up' | 'down'; to: number }
}

/** שורת פירוט אחת בחישוב. amount null = השורה מסבירה ולא מוסיפה כסף. */
export interface PriceLine {
  id: string | null
  label: string | null
  amount: number | null
  detail: string | null
}

export interface PriceHourLine {
  id: string | null
  label: string | null
  hours: number
}

/** מה ש-app.price_calc מחזירה — נשמר כפי שהוא ב-task_pricing.breakdown. */
export interface PriceBreakdown {
  version: number
  model: PricingModel
  total: number
  subtotal: number
  hours: number
  per_worker: number
  base_workers: number
  workers: number
  hour_lines: PriceHourLine[]
  lines: PriceLine[]
}

export interface TaskPricing {
  task_id: string
  price: number
  is_manual: boolean
  breakdown: PriceBreakdown | null
  calculated_at: string | null
}

/**
 * תוספת מחיר על משימה, עם המשפט שמסביר אותה ללקוח (0113).
 *
 * שורה ולא עמודה על `task_pricing`: אירוע חורג נושא יותר מחריגה אחת, ותוספת
 * בלי פירוט היא בדיוק המספר חסר ההסבר שהיא באה להחליף. הסכום חי לצד המחיר
 * ולא בתוכו — מחיר שחושב מהמחשבון נכתב מחדש בכל `recalculate_task_price`,
 * ותוספת שהתמזגה לתוכו הייתה נמחקת שם.
 */
export interface TaskPriceAddon {
  id: string
  task_id: string
  /** שלילי מותר: הנחה היא אותה ישות עם אותו משפט מוצג */
  amount: number
  note: string
  created_by: string | null
  creator_name: string | null
  created_at: string
  deleted_at: string | null
}

/** שורת `event_price_addons` — אותה תוספת, עם שם המשימה שהיא יושבת עליה. */
export interface EventPriceAddon {
  id: string
  task_id: string
  task_label: string
  amount: number
  note: string
  created_at: string
  creator_name: string | null
}

export interface CustomerPricingRule {
  id: string
  customer_id: string
  task_type_id: string
  config: PricingConfig
  is_active: boolean
}

export interface PricingZone {
  id: string
  /** null = אזור גלובלי. אזור של לקוח תמיד גובר עליו. */
  customer_id: string | null
  name: string
  shape: 'polygon' | 'circle'
  /** [[lat, lng], ...] — הסדר שבו Leaflet ו-events.location_lat עובדים */
  points: [number, number][] | null
  center_lat: number | null
  center_lng: number | null
  radius_km: number | null
  travel_hours: number
  surcharge: number
  /** נמוך יותר גובר, כדי שאזור קטן ינצח אזור גדול שמכיל אותו */
  priority: number
  color: string
  notes: string | null
  is_active: boolean
  deleted_at: string | null
}

export interface FieldPermission {
  entity: string
  field_key: string
  can_view: boolean
  can_edit: boolean
}

export type PermissionCategory = 'access' | 'crud' | 'field' | 'action' | 'admin'

export type ScopeType =
  | 'all'
  | 'own'
  | 'customers'
  | 'contractors'
  | 'task_types'
  | 'statuses'
  | 'execution_methods'
  | 'trucks'
  | 'date_window'

/** A row of `permission_registry` — the catalog the admin screens render from. */
export interface PermissionDef {
  key: string
  module: string
  resource: string
  action: string
  label_he: string
  description_he: string | null
  category: PermissionCategory
  is_dangerous: boolean
  applies_to: UserKind[]
  implied_by: string | null
  default_allowed: boolean
  sort_order: number
  is_active: boolean
}

export interface PermissionModule {
  key: string
  label_he: string
  description_he: string | null
  icon: string | null
  sort_order: number
}

/** A row of `field_registry` — drives the per-field view/edit editor. */
export interface FieldDef {
  entity: string
  field_key: string
  label_he: string
  module: string
  table_name: string | null
  column_name: string | null
  is_sensitive: boolean
  default_can_view: boolean
  default_can_edit: boolean
  edit_permission_key: string | null
  sort_order: number
}

export interface PermissionRole {
  id: string
  key: string
  name_he: string
  description_he: string | null
  user_kind: UserKind | null
  is_system: boolean
  sort_order: number
  is_active: boolean
  deleted_at: string | null
}

/** Which rows a user may see, for one resource and one dimension. */
export interface PermissionScope {
  id: string
  profile_id: string | null
  role_id: string | null
  resource: string
  scope_type: ScopeType
  scope_values: string[]
  days_back: number | null
  days_forward: number | null
}

/** The scope rows as `get_my_permissions` returns them (no ids, already resolved). */
export interface MyScope {
  resource: string
  scope_type: ScopeType
  values: string[]
  days_back: number | null
  days_forward: number | null
}

export interface MyPermissions {
  profile: {
    id: string
    full_name: string
    user_kind: UserKind
    is_admin: boolean
    customer_id: string | null
    contractor_id: string | null
    /**
     * שורת הסגל שהחשבון הזה הוא (0178).
     *
     * מלאה רק לעובד בסגל של לקוח שמבצע בעצמו — זה מה שמבדיל בינו
     * לבין מנהל אצל אותו לקוח, ששניהם חשבונות `customer_user` שלו.
     */
    customer_worker_id: string | null
    phone: string | null
    email: string | null
  }
  /** worker / driver / team_lead — what the person does, not what they may do */
  roles: StaffRole[]
  /** the permission roles they belong to */
  app_roles: { id: string; key: string; name_he: string }[]
  customer: {
    id: string
    name: string
    color: string
    can_create_events: boolean
    /** הלקוח מבצע בעצמו: בורר "בוצע ע״י" ורשומת סגל משלו (0120/0133). */
    performed_by_enabled: boolean
    /** לו״ז המחסן פתוח ללקוח הזה (0196). */
    warehouse_schedule_enabled?: boolean
  } | null
  /** legacy nested shape, kept so `can(resource, action)` call sites still work */
  permissions: Record<string, Partial<Record<PermissionAction, boolean>>>
  /** every registry key, already resolved by the server */
  capabilities: Record<string, boolean>
  /**
   * Which kinds of person this user may open an account for, resolved by the
   * server through `app.may_create_profile` — the same predicate the insert
   * policy uses, so the form can never offer an option the write would refuse.
   */
  creatable_user_kinds: UserKind[]
  field_permissions: FieldPermission[]
  scopes: MyScope[]
  /** company form config already intersected with this user's overrides */
  form_config: { field_key: string; state: FieldState }[]
  /**
   * מה שהלקוח של הקורא רואה ועורך בלו״ז (0109). ריק לאיש צוות — הלוח שלו
   * נשלט במפתחות, ולא בקונפיגורציה פר-לקוח.
   */
  board_config: { field_key: string; state: BoardFieldState }[]
  /**
   * הדפים שהוסתרו מהמשתמש (0215), כפי ש-`app.hidden_pages` הכריעה. חסר בשרת
   * שעוד אין בו 0215 — ואז דבר אינו מוסתר. קוראים דרך `hiddenPagesOf`.
   */
  hidden_pages?: string[]
}

/**
 * `dashboard_stats`, the one dashboard RPC. A section the caller holds no key
 * for comes back `null` rather than zero or `[]` — 0 means "none", null means
 * "not for you", and the screen draws the first and omits the second.
 */
export interface DashboardStats {
  events_count: number
  events_upcoming: number
  events_done: number
  tasks_count: number
  tasks_open: number
  tasks_today: number
  tasks_week: number
  tasks_overdue: number
  /** null ללא dashboard.all_workers */
  available_workers: number | null
  /**
   * ‏`id` נוסף ב-0151, ולכן הוא אופציונלי: הוא מגיע רק משרת שכבר קיבל את
   * המיגרציה, והלקוח חייב להמשיך לעבוד גם בלעדיו — הירידה לפרטים היא
   * "אם יש id" ולא הנחה. עד אז הקיבוץ היה לפי שם, ושם אינו כתובת.
   */
  /** null ללא customers.view — ללקוח יש לקוח אחד והגרף חסר משמעות */
  by_customer: { id?: string; name: string; color: string; cnt: number }[] | null
  /** null ללא dashboard.contractors */
  by_contractor: { id?: string; name: string; cnt: number }[] | null
  /** null ללא dashboard.all_workers */
  by_worker: { id?: string; name: string; cnt: number }[] | null
  by_status: { id?: string; name: string; color: string; cnt: number }[]
  /** null ללא dashboard.financial */
  financial: { expected: number; paid: number } | null
  /** null ללא pricing.revenue */
  revenue: {
    total: number
    priced_tasks: number
    by_customer: { id?: string; name: string; color: string; total: number }[] | null
  } | null
  next_events: {
    id: string
    event_date: string
    end_client_name: string | null
    event_number: string | null
    location_text: string | null
  }[]
}

export interface Notification {
  id: string
  recipient_id: string
  type: string
  title: string
  body: string | null
  entity_type: string | null
  entity_id: string | null
  /**
   * לאן הלחיצה מובילה, כפי ש-`app.notification_link` (0054) חישב ברגע היצירה.
   * אותו ערך בדיוק נשלח כ-`url` בהתראת הדחיפה, כדי ששני המסלולים ינחתו יחד.
   */
  link: string | null
  read_at: string | null
  created_at: string
  /** הסוג הושתק לנמען הזה: השורה נשמרה כיומן אך אינה מוצגת בפעמון. */
  muted: boolean
}

/** ערוצי ההתראות (0046). 'inapp' הוא הפעמון במערכת. */
export type NotificationChannel = 'inapp' | 'email' | 'push'

/**
 * המצב שמנהל קובע לתא במטריצה.
 *   off     — לא נשלח, והמשתמש אינו יכול להדליק
 *   opt_in  — כבוי כברירת מחדל, המשתמש יכול להדליק
 *   opt_out — דלוק כברירת מחדל, המשתמש יכול לכבות
 *   forced  — נעול: תמיד נשלח, והמשתמש אינו יכול לכבות
 */
export type NotificationMode = 'off' | 'opt_in' | 'opt_out' | 'forced'

/** הקהלים במטריצה. 'admin' אינו user_kind אלא profiles.is_admin. */
export type NotificationAudience = 'admin' | 'staff' | 'contractor_user' | 'customer_user'

export interface NotificationType {
  key: string
  label_he: string
  description_he: string | null
  group_he: string
  audiences: NotificationAudience[]
  entity_type: string | null
  default_mode_inapp: NotificationMode
  default_mode_email: NotificationMode
  default_mode_push: NotificationMode
  is_active: boolean
  sort_order: number
  /** נשלחת לכל המנהלים, ואפשר לצרף אליה עובדים נוספים (0251) */
  extra_recipients?: boolean
}

/** עובד שמקבל התראת מנהלים מסוג מסוים כמו האדמינים (0251) */
export interface NotificationExtraRecipient {
  type: string
  profile_id: string
}

export interface NotificationPolicy {
  audience: NotificationAudience
  type: string
  channel: NotificationChannel
  mode: NotificationMode
}

export interface NotificationPolicyOverride extends Omit<NotificationPolicy, 'audience'> {
  profile_id: string
  note: string | null
}

/**
 * תחולת התראות (0110): על אילו ישויות סוג התראה חל.
 * ‏customer = customers, ‏contractor = contractors, ‏worker = profiles (סגל).
 */
export type NotificationScopeKind = 'customer' | 'contractor' | 'worker'

/** אין שורה = 'all'. שורה קיימת רק כשמנהל צמצם. */
export interface NotificationScopeMode {
  id: string
  type: string
  entity_kind: NotificationScopeKind
  mode: 'all' | 'selected'
}

export interface NotificationScope {
  id: string
  type: string
  entity_kind: NotificationScopeKind
  entity_id: string
}

/** תא בודד כפי ש-my_notification_settings מחזיר אותו. */
export interface NotificationCell {
  mode: NotificationMode
  enabled: boolean
  /** המנהל קבע — המשתמש אינו יכול לשנות. */
  locked: boolean
  /** הערוץ עצמו דלוק במערכת. */
  channel_enabled: boolean
}

export interface NotificationSetting {
  type: string
  label_he: string
  description_he: string | null
  group_he: string
  channels: Record<NotificationChannel, NotificationCell>
}

export interface PushSubscriptionRow {
  id: string
  profile_id: string
  endpoint: string
  user_agent: string | null
  created_at: string
  last_seen_at: string
  failure_count: number
  last_error: string | null
}

export interface SavedFilter {
  id: string
  profile_id: string
  screen: string
  name: string
  filters: Record<string, unknown>
  is_default: boolean
}

export interface AddressSuggestion {
  provider: string
  place_id: string
  label: string
  lat: number
  lng: number
}

export interface SearchResult {
  kind: 'event' | 'customer' | 'profile' | 'task'
  id: string
  title: string
  subtitle: string
  extra: string | null
}

/* ===== נוכחות ומשמרות ===================================================== */

/** מהיכן העובד מתחיל את המשמרת. */
export type WorkSite = 'field' | 'warehouse'

export interface Warehouse {
  id: string
  name: string
  address: string | null
  lat: number | null
  lng: number | null
  /** null = לפי הרדיוס הגלובלי */
  radius_m: number | null
  color: string
  notes: string | null
  is_active: boolean
  sort_order: number
}

/** משמרת נגזרת — מיוצרת ב-app.planned_shifts ולא נשמרת בשום טבלה. */
export interface PlannedShift {
  profile_id: string
  work_date: string
  seq: number
  shift_start: string
  shift_end: string
  planned_hours: number | null
  work_site: WorkSite
  task_ids: string[]
  first_task_id: string | null
  last_task_id: string | null
  start_lat: number | null
  start_lng: number | null
  end_lat: number | null
  end_lng: number | null
  travel_hours: number | null
  label: string | null
  customer_id: string | null
  customer_color: string | null
  /** המחסן שממנו יוצאים, כשהמשמרת מתחילה במחסן ומישהו נקב בו */
  warehouse_id: string | null
  warehouse_name: string | null
  /**
   * איפה המשמרת נגמרת — לפי המשימה האחרונה בה, ולא לפי הראשונה (0166).
   * ‏`work_site` שלמעלה נשאר שאלה על ההתחלה בלבד.
   */
  end_site: WorkSite | null
  /** המחסן שחוזרים אליו. null כשהמשמרת נגמרת בשטח */
  end_warehouse_id: string | null
  end_warehouse_name: string | null
  /**
   * השטח של המשימה האחרונה — הנקודה השנייה שהחתמת היציאה מקבלת, לצד
   * ‏`end_lat/lng` שהוא מקום הסיום עצמו.
   */
  onsite_end_lat: number | null
  onsite_end_lng: number | null
}

/**
 * שורה ברוסטר של לוח המשמרות, מ-shift_roster.
 *
 * מגיעה מ-RPC ולא מ-profiles כי profiles_select מראה לעובד צוות רק שורות
 * user_kind='staff' — עובד קבלן שקיבל התחברות פשוט אינו שם.
 */
export interface ShiftRosterEntry {
  id: string
  full_name: string
  contractor_id: string | null
  contractor_name: string | null
  is_contractor: boolean
  /** עובד שהושבת מופיע רק אם יש לו שיבוץ בטווח המוצג */
  is_active: boolean
}

/** אדם אחד בצוות של משימה במשמרת (0201). */
export interface ShiftTeamMember {
  /** מזהה יציב לרינדור — ‏`s:` צוות, ‏`c:` עובד קבלן, ‏`o:` סגל הלקוח */
  key?: string
  kind?: 'staff' | 'contractor' | 'customer'
  name: string
  work_site: WorkSite
}

/** משימה אחת בתוך משמרת, מ-shift_task_breakdown. */
export interface ShiftTaskRow {
  task_id: string
  /** מיקומה בסדר הזמנים של המשמרת, החל מ-1 */
  ord: number
  title: string
  task_type_name: string
  task_type_code: string | null
  customer_id: string | null
  customer_name: string | null
  customer_color: string | null
  event_id: string | null
  event_number: string | null
  end_client_name: string | null
  location_text: string | null
  location_lat: number | null
  location_lng: number | null
  work_site: WorkSite
  warehouse_id: string | null
  warehouse_name: string | null
  /** היציאה מהמחסן. null למי שמגיע לשטח, ולמשימה בלי שעת מחסן (0083) */
  warehouse_start_at: string | null
  /** תחילת העבודה בשטח. מאז 0083 זו המשימה עצמה, בלי המחסן שלפניה */
  start_at: string
  onsite_start_at: string
  end_at: string
  hours_count: number | null
  travel_hours: number | null
  /** דקות מסיום המשימה הקודמת. null בראשונה שבמשמרת. */
  gap_minutes: number | null
  /**
   * כמה דקות מהמשימה הזו כבר כוסו על ידי מה שקדם לה במשמרת (0166). ‏0 ברוב
   * המשמרות, וגדול מאפס בדיוק כשהזמנים חופפים — ואז השעות אינן נספרות
   * פעמיים, וזה מה שהמסך אומר.
   */
  overlap_minutes: number
  status_name: string | null
  status_color: string | null
  /** המשאית של העובד עצמו, או הראשית — לתאימות ולטקסט חופשי. ראו truck_list. */
  truck_name: string | null
  /** כל משאיות המשימה לפי סדר. null כשאין משאיות משובצות (אז יש truck_name). */
  truck_list: { id: string; name: string }[] | null
  execution_method_name: string | null
  /** כל התפקידים של העובד במשימה, מסודרים ראש צוות > נהג > עובד (0094).
   *  null/ריק לעובד קבלן, שאין לו שורת task_assignments ולכן אין לו תפקיד. */
  my_role: StaffRole[] | null
  worker_count: number | null
  /** אנשים ולא שורות — מי שעובד וגם נוהג נספר פעם אחת (0201) */
  assigned_count: number
  /**
   * null למי שאין לו board.view_staffing. מאז 0083 גם נקודת ההתחלה של כל אחד,
   * ומאז 0201 אדם אחד לרשומה — כולל עובדי הקבלן וסגל הלקוח. ‏`key` ו-`kind`
   * אופציונליים כי החזית עולה לאוויר בלי קשר למיגרציה.
   */
  team: ShiftTeamMember[] | null
  /** איש הקשר של הלקוח — למי שהשדה פתוח לו, או לראש הצוות של האירוע (0083) */
  contact_name: string | null
  contact_phone: string | null
  notes: string | null
}

/** הפירוק המלא של משמרת אחת למשימות שמרכיבות אותה. */
export interface ShiftBreakdown {
  profile_id: string
  full_name: string | null
  tasks: ShiftTaskRow[]
  totals: {
    tasks: number
    /** איחוד חלונות המשימות, ולא סכומם: חפיפה נספרת פעם אחת (0166) */
    work_hours: number
    /** ההפרש בין סכום המשימות לאיחוד שלהן — כמה מהיום נספר פעמיים */
    overlap_hours: number
    /** הנסיעה של המשימה האחרונה בלבד — כמו בגזירה עצמה, ולא סכום */
    travel_hours: number
    idle_minutes: number
  }
  /** מחושב מחדש מהמשימות, ולא מהשורה שממנה נפתחה המגירה */
  shift: {
    start: string | null
    end: string | null
    /** האתר שבו המשמרת מתחילה */
    work_site: WorkSite | null
    warehouse_name: string | null
    /** והאתר שבו היא נגמרת — לפי המשימה האחרונה (0166) */
    end_work_site: WorkSite | null
    end_warehouse_name: string | null
  }
}

/**
 * שורת חישוב אחת בפירוט השכר.
 *
 * `hours` ו-`rate` הם null בשורה שאינה מכפלה — הבונוס למשמרת הוא סכום קבוע,
 * ו-"0:00 × 0" בעמודה שלידו היה שקר. מי שמציג שורות חייב לדלג עליהם.
 */
export interface PayLine {
  key: string
  label: string
  hours: number | null
  rate: number | null
  /** null כשאין תעריף שעתי, או כשלמשתמש אין הרשאה לראות סכומים */
  amount: number | null
}

export interface PayBreakdown {
  version: number
  paid_hours: number
  worked_hours: number
  base_hours: number
  overtime_hours: number
  topup_hours: number
  is_rest_day: boolean
  /** דקות האיחור מול המשמרת המתוכננת, ומה שהן עשו להשלמה (0084) */
  late_minutes?: number
  /** התקרה אחרי ניכוי האיחור. null כשההשלמה נשמטה, או כשאין השלמה כלל. */
  topup_target?: number | null
  /** האיחור עבר את הסף שהוגדר לעובד, ולכן אין השלמה בכלל */
  topup_forfeited?: boolean
  /**
   * ההשלמה בוטלה ידנית על המשמרת הזו (0152). שדה נפרד מ-`topup_forfeited`
   * במכוון: "מישהו החליט" ו"האיחור אכל אותה" הם שתי תשובות שונות לעובד
   * ששואל למה לא הושלם לו.
   */
  topup_waived?: boolean
  /** מה שמובטח לעובד לפי כרטיסו, לפני איחור ולפני ביטול. null = אין השלמה. */
  topup_min_hours?: number | null
  /** השדות האלה מושמטים מהאובייקט למי שאינו רשאי לראות כסף */
  hourly_rate?: number | null
  rate_hours?: number
  /** סך מה שאינו שעות. כלול ב-total ואינו נוסף עליו. */
  bonus?: number
  /** שלושת המקורות שמרכיבים את `bonus` (0084) */
  bonus_manual?: number
  bonus_lead?: number
  bonus_shift?: number
  total?: number | null
  lines?: PayLine[]
}

/**
 * מצב האישור של רשומת נוכחות. pending הוא דיווח ידני של עובד שטרם הוכרע,
 * ואינו נספר בשעות ובשכר עד שיאושר.
 */
export type AttendanceStatus = 'pending' | 'approved' | 'rejected'

/**
 * בקשת תיקון שעות פתוחה על רשומת נוכחות (0165).
 *
 * העובד מבקש, והרשומה עצמה אינה זזה: `clock_in_at` ו-`clock_out_at` נשארים
 * מה שהם עד שמנהל מאשר. לכן שני השדות כאן הם *הצעה* ולא נתון, ומי שמצייר
 * שורה שיש עליה בקשה צריך לומר את זה למי שקורא אותה.
 */
export interface AttendanceCorrection {
  clock_in_at: string
  /** null = הבקשה אינה נוגעת ביציאה; במשמרת פתוחה זה אומר שהיא נשארת פתוחה */
  clock_out_at: string | null
  note: string | null
  at: string
}

export interface AttendanceEntry {
  id: string
  profile_id: string
  work_date: string
  seq: number
  shift_start: string | null
  shift_end: string | null
  planned_hours: number | null
  work_site: WorkSite | null
  task_ids: string[]
  clock_in_at: string
  clock_out_at: string | null
  clock_in_lat: number | null
  clock_in_lng: number | null
  clock_in_distance_m: number | null
  clock_out_distance_m: number | null
  raw_clock_in_at: string | null
  raw_clock_out_at: string | null
  actual_hours: number | null
  source: 'clock' | 'manual'
  status: AttendanceStatus
  reviewed_by: string | null
  reviewed_at: string | null
  flags: string[]
  employee_note: string | null
  manager_note: string | null
  /** מיקום במילים, מדיווח ידני שאין לו GPS לאמת מולו (0084) */
  clock_in_place: string | null
  clock_out_place: string | null
  edited_at: string | null
  /** בקשת תיקון פתוחה, כעמודות הגולמיות של הרשומה (0165) */
  req_clock_in_at: string | null
  req_clock_out_at: string | null
  req_note: string | null
  req_at: string | null
}

/** שורת הדוח, כפי ש-attendance_report מרכיב אותה. */
export interface AttendanceReportRow {
  id: string
  profile_id: string
  full_name: string
  contractor_id: string | null
  work_date: string
  seq: number
  shift_start: string | null
  shift_end: string | null
  planned_hours: number | null
  work_site: WorkSite | null
  task_ids: string[]
  clock_in_at: string
  clock_out_at: string | null
  actual_hours: number | null
  in_distance_m: number | null
  out_distance_m: number | null
  /**
   * הנקודה שנדגמה ברגע ההחתמה (0166). המרחק אומר כמה, ולא לאיזה צד — ולכן
   * שניהם מוצגים. ‏null כשלא נקראה קריאת מיקום, ובכל דיווח ידני.
   */
  in_lat: number | null
  in_lng: number | null
  out_lat: number | null
  out_lng: number | null
  raw_clock_in_at: string | null
  raw_clock_out_at: string | null
  source: 'clock' | 'manual'
  status: AttendanceStatus
  reviewed_at: string | null
  flags: string[]
  employee_note: string | null
  manager_note: string | null
  /** מיקום במילים, מדיווח ידני. ניתן לעריכה בידי מי שמתקן את הרשומה (0084) */
  clock_in_place: string | null
  clock_out_place: string | null
  /**
   * שם המחסן שממנו יצאה המשמרת, כפי שהדוח גוזר אותו מהמשימות שהרכיבו אותה
   * (0153). null במשמרת שטח ובדיווח ידני, שאין לו משמרת משובצת לגזור ממנה.
   */
  work_place: string | null
  /**
   * ואיפה היא נגמרה: האתר של המשימה האחרונה, ושם המחסן שחוזרים אליו (0166).
   * ‏null בדיווח ידני, שאין לו משמרת משובצת לגזור ממנה.
   */
  end_work_site: WorkSite | null
  end_work_place: string | null
  edited_at: string | null
  /** האם שעות נוספות חלות על העובד הזה — ההגדרה האפקטיבית שלו, לא כמה עשה */
  overtime_enabled: boolean
  /** נימוק הבונוס. null גם כשאין בונוס וגם כשאין הרשאה לראות סכומים */
  bonus_note: string | null
  /** בקשת תיקון שעות שממתינה להכרעה, או null כשאין (0165) */
  correction: AttendanceCorrection | null
  pay: PayBreakdown
}

export interface AttendanceReport {
  rows: AttendanceReportRow[]
  /**
   * האם להציג סכומים: מי שרואה את הכסף של כולם, או מי שכל הדוח הוא שלו
   * ומחזיק `attendance.view_own_pay` — העובד רואה את השכר שלו (0198).
   */
  can_see_pay: boolean
  /** הסיכומים סופרים שורות מאושרות בלבד; מה שממתין נספר בנפרד */
  totals: {
    entries: number
    pending: number
    pending_hours: number
    actual_hours: number
    paid_hours: number
    overtime_hours: number
    /** כמה שורות בטווח נושאות בקשת תיקון פתוחה (0165) */
    corrections: number
    /** סך הבונוסים. כלול ב-total ואינו נוסף עליו; null בלי הרשאת כסף */
    bonus: number | null
    total: number | null
  }
}

/** שורה אחת מקובץ הסיבוס, כפי שהדפדפן שולח אותה ל-`cibus_import` (0210) */
export interface CibusImportRow {
  txn_no: number
  /** שעון ישראל, בלי אזור זמן: '2026-08-31T00:25'. השרת ממקם אותה. */
  occurred_local: string
  user_no: number | null
  first_name: string | null
  last_name: string | null
  employee_name: string
  merchant: string | null
  deal_type: string | null
  amount: number
  company_part: number | null
  employee_part: number | null
}

export interface CibusImportResult {
  inserted: number
  updated: number
  /** עובדי סיבוס מהקובץ שטרם צומדו לעובד במערכת */
  unlinked: { link_key: string; employee_name: string }[]
}

export interface CibusTransaction {
  id: string
  txn_no: number
  occurred_at: string
  link_key: string
  /** השם כפי שהוא בסיבוס */
  employee_name: string
  /** null כשעובד הסיבוס טרם צומד לעובד במערכת */
  profile_id: string | null
  full_name: string | null
  merchant: string | null
  deal_type: string | null
  amount: number
  /** דיווח הנוכחות שהמשיכה נפלה בו (או עד שעה לפניו/אחריו); null = בלי נוכחות */
  entry_id: string | null
}

export interface CibusEmployeeTotals {
  profile_id: string
  full_name: string
  count: number
  amount: number
  matched_count: number
  matched_amount: number
  unmatched_count: number
  unmatched_amount: number
}

export interface CibusReport {
  transactions: CibusTransaction[]
  employees: CibusEmployeeTotals[]
  unlinked: { link_key: string; employee_name: string; count: number; amount: number }[]
  totals: {
    count: number
    amount: number
    matched_count: number
    matched_amount: number
    /** בלי נוכחות — של עובדים שזוהו בלבד (0211); מי שלא זוהה נספר ב-unlinked_* */
    unmatched_count: number
    unmatched_amount: number
    unlinked_count: number
    unlinked_amount: number
  }
  last_import_at: string | null
}

export interface WorkerPaySettings {
  profile_id: string
  hourly_rate: number | null
  overtime_enabled: boolean
  min_hours_per_shift: number | null
  /** תוספת בשקלים לכל משימה במשמרת שבה העובד רשום כראש צוות (0084) */
  team_lead_bonus: number | null
  /** תוספת קבועה בשקלים לכל משמרת (0084) */
  shift_bonus: number | null
  /** איחור מעל כך דקות מבטל את ההשלמה כליל. null = היא רק מתקצרת. */
  late_topup_forfeit_minutes: number | null
  travel_paid: boolean
  /** null בכל אחד מאלה = לך לפי ההגדרה הגלובלית */
  clock_enabled: boolean | null
  requires_location: boolean | null
  location_radius_m: number | null
  allow_early_clock_in: boolean | null
  early_grace_minutes: number | null
  allow_clock_without_shift: boolean | null
  notes: string | null
}

/**
 * ‏`app_settings['company.details']` — פרטי החברה שמודפסים בכותרת של הצעת
 * המחיר (0170), ושיעור המע״מ שמופיע בה כשורה נפרדת.
 *
 * הם יושבים בהגדרות ולא בקוד מסיבה אחת: מספר טלפון או שיעור מע״מ שמשתנים
 * אינם אמורים לדרוש פריסה. ‏`logo_path` מצביע לדלי `company-assets`.
 */
export interface CompanyDetails {
  name: string
  tax_id: string
  phone: string
  email: string
  logo_path: string | null
  vat_pct: number
  /** ההתחלה של שורת החתימה; התאריך והשעה נוספים אליה בזמן ההפקה */
  quote_footer: string
}

export interface OvertimeTier {
  /** null = "וכל מה שמעל" */
  hours: number | null
  rate: number
}

export interface OvertimeConfig {
  version: number
  daily: { base_hours: number; tiers: OvertimeTier[] }
  rest_day: { dow: number[]; base_hours: number; base_rate: number; tiers: OvertimeTier[] }
  weekly: { enabled: boolean; base_hours: number; rate: number }
  rounding: { minutes: number; mode: 'nearest' | 'up' | 'down' }
  top_up: { counts_toward_overtime: boolean }
}

export interface ClockConfig {
  version: number
  merge_gap_minutes: number
  clock_enabled: boolean
  requires_location: boolean
  location_radius_m: number
  allow_early_clock_in: boolean
  early_grace_minutes: number
  allow_clock_without_shift: boolean
  max_accuracy_m: number
  auto_close_after_hours: number
  /** דיווח משמרת ידני של עובד, לאישור מנהל */
  self_entry: {
    enabled: boolean
    max_backdate_days: number
    max_hours: number
  }
}

/**
 * הסיבה שהכניסה חסומה כרגע. ‏`reason` הוא לקוד שרוצה להבחין בין המקרים,
 * ו-`message` הוא מה שנאמר לעובד — שניהם נגזרים בשרת, כדי שההודעה שלפני
 * הלחיצה תהיה בדיוק זו שאחריה (0168).
 */
export interface ClockInBlock {
  reason: 'clock_disabled' | 'no_shift' | 'too_early' | 'shift_ended'
  message: string
}

/** מה שדף השעון צריך כדי לצייר את עצמו, מ-attendance_my_status. */
export interface ClockStatus {
  open_entry: AttendanceEntry | null
  shift: PlannedShift | null
  rules: ClockConfig
  /**
   * האם ה**החתמה הבאה** תדרוש קריאת מיקום — נגזר בשרת מ-`requires_location`
   * *וגם* מקיומה של נקודת ייחוס לאמת מולה (0159). אירוע שהמיקום שלו הוקלד
   * ידנית בלי קואורדינטות אינו מספק כזו, ואז אין מה לבקש מהעובד.
   */
  location_required: boolean
  /**
   * האם אפשר להחתים **כניסה** ברגע הזה. השרת מכריע (`app.clock_in_gate`),
   * והמסך רק מצייר לפי התשובה — הכלל עצמו נאכף ב-`attendance_clock_in`
   * ולא כאן (0168). כשיש משמרת פתוחה הכפתור ממילא מציע יציאה, ולכן המסך
   * שואל את זה רק כשאין.
   */
  can_clock_in: boolean
  /** למה הכניסה חסומה, ומה נאמר לעובד. null כשהיא פתוחה (0168) */
  clock_in_block: ClockInBlock | null
  can_submit: boolean
  /** האם מותר לי לבקש תיקון שעות על רשומה קיימת (0165) */
  can_request_correction: boolean
  today: AttendanceEntry[]
  /** הדיווחים הידניים שלי שממתינים לאישור או שנדחו, 45 יום אחורה */
  reports: AttendanceEntry[]
  /** בקשות התיקון הפתוחות שלי, באותו חלון של 45 יום (0165) */
  corrections: AttendanceEntry[]
}

/**
 * שורה אחת מ-assignment_conflicts: מישהו שמשובץ למשימה הנבדקת ומשובץ גם
 * למשימה שחופפת לה בזמן.
 */
export interface AssignmentConflict {
  kind: 'worker' | 'contractor_worker' | 'truck'
  subject_id: string
  subject_name: string | null
  role: string | null
  task_id: string
  task_label: string | null
  customer_name: string | null
  task_date: string
  starts_at: string
  ends_at: string
}

/* ===== מפת עומסים (0173) ===================================================
 *
 * שלושת הממדים שהקיבולת נמדדת בהם. הם מפתחות ולא מחרוזות חופשיות מפני
 * שהם מופיעים בשלושה מקומות — התקרה, האחוז, ושם הצוואר — וכל שלושתם
 * חייבים להסכים על אותו שם.
 */
export type LoadDimension = 'workers' | 'trucks' | 'leads'

/** ‏`configured` = המשרד נקב במספר; `derived` = נספר מהמאגר הפעיל. */
export type CapacitySource = 'configured' | 'derived'

export type LoadScope = 'internal' | 'contractor' | 'all'

export interface LoadCapacity {
  workers: number
  trucks: number
  team_leads: number
  source: { workers: CapacitySource; trucks: CapacitySource; team_leads: CapacitySource }
  scope?: LoadScope
  contractor_id?: string | null
}

export interface OpsCapacityConfig {
  workers: number | null
  trucks: number | null
  team_leads: number | null
  contractors?: Record<string, { workers?: number | null; trucks?: number | null; team_leads?: number | null }>
}

/**
 * יום אחד על המפה החודשית.
 *
 * ‏`peak_*` הם **מקבילות** — כמה רץ באותו רגע בשעה הצפופה של היום — ואילו
 * השדות בלי הקידומת הם הסך היומי. שתי משימות זו אחר זו ושתיים חופפות
 * נושאות אותו `tasks` ו-`peak_tasks` שונה, וזה כל מה שהמפה מנסה לומר.
 */
export interface LoadDay {
  day: string
  /** כל משימות היום — מתוזמנות ולא (0181) */
  tasks: number
  /** מתוכן, אלה שיושבות על ציר השעות */
  timed: number
  /** משימות של היום שאין להן שעה, ולכן אינן על ציר השעות */
  untimed: number
  worker_need: number
  staffed: number
  /** ‏`worker_need` פחות `staffed`, לא שלילי — מה שעוד צריך לאייש */
  gap: number
  /** ראשי צוות שהיום דורש, ומה שכבר שובץ מהם (0181) */
  lead_need: number
  lead_staffed: number
  /** משאיות שהיום דורש — לפי `truck_count` של האירוע — ומה ששובץ (0181) */
  truck_need: number
  truck_assigned: number
  worker_hours: number
  delegated: number
  customers: number
  sites: number
  /** השעה שבה נמדדה הפסגה. null ביום בלי משימות מתוזמנות */
  peak_hour: number | null
  peak_tasks: number
  peak_workers: number
  /** הפסגה היא של ה**דרישה**; מה ששובץ נוסע לצדה (0181) */
  peak_trucks: number
  peak_trucks_assigned: number
  peak_leads: number
  peak_leads_staffed: number
  peak_sites: number
  peak_warehouses: number
  /** כמה שעות ביום יש בהן ולו משימה אחת — חפיפה נספרת פעם אחת */
  busy_hours: number
}

export interface LoadHeatmapResult {
  /** ‏null = הנתון אינו זמין בהרשאות הקורא (היקף מצומצם, או שאינו מהמשרד) */
  days: LoadDay[] | null
  meta: { from?: string; to?: string; capacity?: LoadCapacity; scope?: LoadScope; contractor_id?: string | null; denied: boolean }
}

/** משבצת שעה אחת בפילוח היומי. כל המספרים הם מקבילות. */
export interface LoadHour {
  hour: number
  tasks: number
  workers: number
  staffed: number
  gap: number
  /** משאיות **נדרשות** באותה שעה, ומה ששובץ בפועל (0181) */
  trucks: number
  trucks_assigned: number
  /** ראשי צוות נדרשים, ומה ששובץ */
  leads: number
  leads_staffed: number
  customers: number
  sites: number
  /** כמה מחסנים שונים משלחים באותה שעה — תחרות על רציף ההעמסה */
  warehouses: number
  delegated: number
}

/** משימה שנוגעת ביום הנבחר, גם כשהיא מתוארכת ליום אחר (0163). */
export interface LoadTask {
  task_id: string
  task_date: string
  label: string | null
  task_type: string | null
  customer: string | null
  color: string | null
  /** האם יש למשימה שעה. ‏false = היא נספרת ביום, לא בשעה (0181) */
  timed: boolean
  /** קצות החלון כ-ISO, כולל היציאה מהמחסן כשיש כזו. null למשימה בלי שעה */
  start: string | null
  end: string | null
  worker_need: number
  staffed: number
  needs_lead: boolean
  /** ‏0 או 1 — ראש צוות אחד לכל היותר על משימה */
  lead_staffed: number
  /** משאיות נדרשות, ומה ששובץ בפועל */
  truck_need: number
  trucks: number
  truck_names: { id: string; name: string }[] | null
  site: string | null
  delegated: boolean
  contractor_id?: string | null
  status_name: string | null
  status_color: string | null
}

export interface LoadDayResult {
  hours: LoadHour[] | null
  tasks: LoadTask[] | null
  meta: { date?: string; capacity?: LoadCapacity; scope?: LoadScope; contractor_id?: string | null; denied: boolean }
}

/** הכנה (לפני האירוע) או החזרה (אחריו) — שתי העמודות של כל אירוע בלו״ז המחסן (0196). */
export type WarehouseTaskKind = 'prep' | 'return'

/**
 * שורה של `warehouse_schedule` (0196). קיימת לכל אירוע גם כשעוד לא נערכה —
 * ואז כל ערך הוא ברירת המחדל שלו, והתאריך נגזר מההקמה/הפירוק.
 */
export interface WarehouseScheduleRow {
  event_id: string
  kind: WarehouseTaskKind
  customer_id: string
  customer_name: string
  customer_color: string
  event_number: string | null
  end_client_name: string | null
  event_date: string
  /** התאריך האפקטיבי: מה שהמחסן קבע, או הנגזר (0226): הכנה = הקמה − 3 ימים,
   *  החזרה = יום סיום הפירוק אם הסתיים עד 10:00, אחרת למחרת */
  task_date: string
  /** האם התאריך נקבע ביד (ולא נגזר) */
  date_is_manual: boolean
  start_time: string | null
  duration_hours: number
  notes: string | null
  final_approved: boolean
  event_ready: boolean
  checked: boolean
  updated_at: string | null
}

/* ===== תלושי שכר (0218) ===== */

/**
 * שורה של `payslip_amounts`. הסכומים כפי שנקראו מהתלוש או הוקלדו; ביטוח לאומי
 * מעסיק ושלושת האחרונים מחושבים במסד (0219).
 */
export interface PayslipAmounts {
  gross_pay: number | null
  net_pay: number | null
  /** חייב מ.ה. — הבסיס לביטוח לאומי מעסיק */
  taxable_income: number | null
  income_tax: number | null
  employee_national_insurance: number | null
  employee_health_tax: number | null
  employee_pension: number | null
  employee_study_fund: number | null
  employer_pension: number | null
  employer_severance: number | null
  employer_study_fund: number | null
  /** מחושב מ-taxable_income לפי מדרגות הביטוח הלאומי שבהגדרות; null בלי חייב מ.ה. או בלי מדרגות */
  employer_national_insurance: number | null
  employer_other: number | null
  printed_employer_cost: number | null
  /** סך תשלומי המעסיק (מחושב) */
  employer_contributions: number
  /** ברוטו + תשלומי המעסיק (מחושב); null כשאין ברוטו */
  employer_cost: number | null
  /** ברוטו − נטו (מחושב) */
  deductions: number | null
  source: 'reading' | 'manual'
  updated_at: string
}

/** מה שהטופס כותב — בלי מה שהמסד מחשב. */
export type PayslipAmountKey = Exclude<
  keyof PayslipAmounts,
  'employer_national_insurance' | 'employer_contributions' | 'employer_cost' | 'deductions' | 'source' | 'updated_at'
>

/** מדרגת ביטוח לאומי מעסיק (0219): עד `up_to` (null — בלי תקרה), באחוזים. */
export interface PayslipNiBracket {
  up_to: number | null
  rate: number
}

/** סט מדרגות לתקופה (0223): חודשים 'YYYY-MM-01', תפוגה כוללת; null — בלי תפוגה. */
export interface PayslipNiSet {
  id: string
  valid_from: string
  valid_to: string | null
  brackets: PayslipNiBracket[]
}

/** תלוש במסך המנהל — שורה של `payslips_board`. */
export interface PayslipBoardRow {
  id: string
  batch_id: string
  file_name: string
  page_count: number
  page_from: number
  page_to: number
  /** 'YYYY-MM-01' */
  period: string
  profile_id: string | null
  full_name: string | null
  /** העובד הוא עובד קבלן — שם הקבלן (0220) */
  contractor_name: string | null
  /** תלוש של עובד קבלן — אינו בסיכומי החודש (0223) */
  contractor_worker: boolean
  assigned_at: string | null
  /** סומן "ללא שיוך" (0220): אינו ממתין, ונספר בסיכומים */
  skipped: boolean
  detected_kind: 'payslip' | 'other' | null
  detected_name: string | null
  detected_employee_no: string | null
  detected_period: string | null
  suggested_profile_id: string | null
  suggested_name: string | null
  has_previous: boolean
  same_month_count: number
  /** רק עם payslips.employer_cost, ורק כשיש סכומים */
  amounts: PayslipAmounts | null
}

export interface PayslipBoardTotals {
  count: number
  with_amounts: number
  gross_pay: number
  net_pay: number
  employer_contributions: number
  employer_cost: number
}

export interface PayslipBoard {
  can_manage: boolean
  can_view_cost: boolean
  slips: PayslipBoardRow[]
  totals: PayslipBoardTotals | null
}

/** קובץ שהועלה — שורה של `payslip_batches_overview`. */
export interface PayslipBatchOverview {
  id: string
  file_name: string
  page_count: number
  period: string
  created_at: string
  read_at: string | null
  uploaded_by: string | null
  slips: number
  assigned: number
  /** סומנו "ללא שיוך" (0220) */
  skipped: number
  read_pages: number
}

/** מי שאפשר לשייך אליו תלוש — `payslip_assignees()` (0220). */
export interface PayslipAssignee {
  id: string
  full_name: string
  user_kind: 'staff' | 'contractor_user'
  contractor_name: string | null
}

/** תלוש של העובד עצמו — `payslips` דרך RLS. */
export interface MyPayslip {
  id: string
  batch_id: string
  page_from: number
  page_to: number
  period: string
  assigned_at: string | null
}

/* ===== משימות ניהול (0227) ================================================= */

export type MissionRecurrence = 'none' | 'daily' | 'weekly' | 'monthly'

export interface MissionStep {
  id: string
  title: string
  done: boolean
}

/** משימה של מנהל מערכת — שורה ב-`missions_board`. */
export interface Mission {
  id: string
  title: string
  description: string | null
  owner_id: string
  owner_name: string
  created_by: string | null
  due_at: string
  /** 1 = הכי דחוף */
  priority: 1 | 2 | 3 | 4
  recurrence: MissionRecurrence
  status: 'open' | 'done'
  done_at: string | null
  postpone_count: number
  created_at: string
  steps: MissionStep[]
}

/** `missions_board(p_owner)` — הלוח. */
export interface MissionsBoard {
  /** שעון השרת — הזמן עד היעד נמדד ממנו */
  now: string
  overdue: number
  admins: { id: string; full_name: string }[]
  missions: Mission[]
}

export interface MissionDay {
  day: string
  done: number
  on_time: number
  open: number
  overdue: number
}

/** `missions_stats(p_owner, p_days)`. */
export interface MissionsStats {
  done_total: number
  done_30: number
  on_time_30: number
  early_total: number
  daily: MissionDay[]
}

/** מה ש-`mission_complete` מחזירה. */
export interface MissionCompleteResult {
  on_time: boolean
  next_id: string | null
}

/* ===== חשבוניות ספקים (0233) ===== */

export type InvoiceDocType = 'tax_invoice' | 'tax_invoice_receipt' | 'receipt' | 'credit' | 'other'
export type InvoiceCategory =
  | 'subcontractors'
  | 'equipment'
  | 'vehicle'
  | 'fuel'
  | 'rent'
  | 'utilities'
  | 'communication'
  | 'software'
  | 'office'
  | 'food'
  | 'professional'
  | 'marketing'
  | 'insurance'
  | 'travel'
  | 'maintenance'
  | 'other'

export interface InvoiceLine {
  line_no: number
  description: string
  quantity: number | null
  unit_price: number | null
  total: number | null
}

/** שורה מ-`invoices_board` (app.invoice_json) */
export interface Invoice {
  id: string
  source: 'upload' | 'camera' | 'gmail'
  file_name: string
  file_path: string
  read_status: 'pending' | 'done' | 'failed'
  read_error: string | null
  read_at: string | null
  doc_type: InvoiceDocType
  vendor_name: string | null
  vendor_tax_id: string | null
  invoice_number: string | null
  issue_date: string | null
  period: string
  currency: string
  amount_before_vat: number | null
  vat_amount: number | null
  total_amount: number | null
  category: InvoiceCategory
  description: string | null
  recipient_name: string | null
  recipient_tax_id: string | null
  company_id: string | null
  company_name: string | null
  notes: string | null
  reviewed_at: string | null
  gmail_from: string | null
  gmail_subject: string | null
  gmail_date: string | null
  created_at: string
  duplicate: boolean
  lines: InvoiceLine[]
}

export interface InvoiceTotals {
  count: number
  before_vat: number
  vat: number
  total: number
  foreign: number
  unread: number
  unreviewed: number
  missing_total: number
}

export interface InvoiceMonth {
  period: string
  count: number
  total: number
  vat: number
  unreviewed: number
}

export interface InvoicesBoard {
  period: string
  invoices: Invoice[]
  totals: InvoiceTotals
  categories: { category: InvoiceCategory; count: number; total: number; vat: number }[]
  months: InvoiceMonth[]
}

export interface InvoiceCompany {
  id: string
  name: string
  tax_id: string | null
  aliases: string[]
  active: boolean
}

export interface InvoiceGmailAccount {
  id: string
  email: string
  active: boolean
  query_extra: string
  connected_at: string
  synced_until: string | null
  last_run_at: string | null
  last_error: string | null
  connected: boolean
  messages: number
  imported: number
}

export interface InvoiceGmailStatus {
  accounts: InvoiceGmailAccount[]
  companies: number
}

/* ===== עוזר הוואטסאפ (0236) ============================================== */

/** מספר וואטסאפ שמחובר לפרופיל */
export interface WaLink {
  id: string
  profile_id: string
  /** "9725…@c.us" או "…@lid" */
  wa_id: string
  display_name: string | null
  linked_at: string
  profiles?: { full_name: string } | null
}

/** מספר הבוט, מ-app_settings ‏whatsapp.bot (נכתב בפונקציית הקצה) */
export interface WaBot {
  wid?: string
  phone?: string
}

export interface WaLinkCode {
  code: string
  expires_at: string
  bot: WaBot
}

/** קבוצה שהעוזר מחובר אליה */
export interface WaChat {
  chat_id: string
  is_group: boolean
  name: string | null
  active: boolean
  bound_at: string
  participants_ok: boolean
  participants_checked_at: string | null
  bound_by_profile?: { full_name: string } | null
}

export type WaMessageStatus = 'received' | 'queued' | 'processing' | 'answered' | 'ignored' | 'failed' | 'sent'

export interface WaMessage {
  id: string
  direction: 'in' | 'out'
  chat_id: string
  profile_id: string | null
  body: string | null
  status: WaMessageStatus
  error: string | null
  created_at: string
  profiles?: { full_name: string } | null
}

/* ===== עוזר ה-AI באפליקציה (0250, edge `assistant-chat`) ===================== */

export type AssistantTone = 'danger' | 'warning' | 'info' | 'success'
export type AssistantArea = 'crew' | 'attendance' | 'money' | 'fleet' | 'system' | 'general'

/** שורה בכרטיס "מה חשוב היום" ובסיכום היומי (`composeBrief` בשרת) */
export interface AssistantBriefItem {
  id: string
  tone: AssistantTone
  area: AssistantArea
  title: string
  detail?: string
  /** השאלה שנשלחת לעוזר בלחיצה */
  prompt: string
}

/** שינוי שהעוזר הכין וממתין ל"אשר" (`assistant_pending`) */
export interface AssistantPending {
  id: string
  preview: string[]
  links: string[]
  expires_at: string
}

export interface AssistantBrief {
  items: AssistantBriefItem[]
  pending: AssistantPending | null
  /** false — חסר מפתח ה-API בשרת: הכרטיס עובד, השיחה לא */
  configured: boolean
}

export interface AssistantDigestSettings {
  enabled: boolean
  /** HH:MM, שעון ישראל */
  time: string
}

/** `assistant_digest_today()` */
export interface AssistantDigestToday {
  settings: AssistantDigestSettings
  digest: {
    day: string
    danger: number
    warning: number
    items: AssistantBriefItem[]
    created_at: string
    seen_at: string | null
  } | null
}

/** מה שה-edge שולח שורה אחרי שורה בזמן הודעה */
export type AssistantStreamEvent =
  | { type: 'start' }
  | { type: 'tool'; name: string; label: string }
  | { type: 'done'; text: string; pending: AssistantPending | null; stop?: string }
  | { type: 'error'; message: string }
