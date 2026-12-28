// Every Arabic text of the interface. Casual Hijazi, short, without hamza on the alef.

import { POLICY, PUNISHMENT, SCAN } from '../../config/protection.js';

export const bold = text => `**${text}**`;

export const messages = Object.freeze({
  help: {
    greeting: userId => `Hey <@${userId}>`,
    question: 'وش تبي يالمزيون',
    placeholder: 'اختار وش تبي',
    protection: 'اعدادات الحماية من الصور',
    addOwner: 'اضافة اونر',
    removeOwner: 'ازالة اونر',
    listOwners: 'عرض المسؤولين'
  },
  protection: {
    title: 'حماية الصور',
    state: 'الحماية',
    on: 'شغالة',
    off: 'طافية',
    broken: 'متوقفة لين يتصلح الفحص',
    scan: 'النوع',
    limit: 'الليمت',
    punishment: 'العقوبة',
    logs: 'اللوقات',
    logsReady: 'متستبة',
    logsMissing: 'لسى ما تستبت'
  },
  buttons: {
    limit: 'حد الليمت',
    scan: 'حدد النوع',
    logs: 'تستيب اللوقات',
    punishment: 'حدد العقوبة',
    exemptions: 'الاستثناءات',
    scanSettings: 'اعدادات الفحص',
    turnOff: 'طفي الحماية',
    turnOn: 'شغل الحماية',
    thresholds: 'حدود الثقة ووقت الربط',
    back: 'رجوع'
  },
  scans: { [SCAN.BASIC]: 'فحص عادي', [SCAN.ADVANCED]: 'فحص متقدم', [SCAN.DEEP]: 'فحص عميق' },
  scanHints: {
    [SCAN.BASIC]: 'اسرع واخف على الجهاز',
    [SCAN.ADVANCED]: 'يقرا النص كامل ويفهم الصورة',
    [SCAN.DEEP]: 'ادق شي بس ياخذ وقت اكثر'
  },
  punishments: { [PUNISHMENT.DELETE]: 'حذف فقط', [PUNISHMENT.TIMEOUT]: 'تايم اوت', [PUNISHMENT.KICK]: 'كيك', [PUNISHMENT.BAN]: 'باند' },
  policies: { [POLICY.STRICT]: 'صارم', [POLICY.SCAM_ONLY]: 'النصب بس' },
  policyHints: { [POLICY.STRICT]: 'يمنع النصب وكل الانواع اللي تحددها', [POLICY.SCAM_ONLY]: 'يمنع صور النصب الواضحة بس' },
  categories: {
    mrbeast: 'صور مستر بيست العادية',
    trading: 'صور التداول العادية',
    promotions: 'اعلانات التداول والكريبتو',
    transactions: 'صور السحب والتحويلات'
  },
  layers: { ocr: 'قراية النص', visual: 'المطابقة البصرية', qr: 'فحص الباركود', multiImage: 'ربط صور العضو ببعض' },
  scanSettings: {
    title: 'اعدادات الفحص',
    policy: 'السياسة',
    thresholds: 'العقوبة من',
    review: 'المراجعة من',
    correlation: 'وقت الربط',
    seconds: 'ثانية',
    policyPlaceholder: 'اختار السياسة',
    categoriesPlaceholder: 'اختار الممنوع',
    layersPlaceholder: 'اختار طبقات الفحص'
  },
  exemptions: {
    title: 'الاستثناءات',
    members: 'الاعضاء',
    roles: 'الرولات',
    channels: 'الرومات',
    membersPlaceholder: 'اختار الاعضاء الموثوقين',
    rolesPlaceholder: 'اختار الرولات الموثوقة',
    channelsPlaceholder: 'اختار الرومات المستثنية',
    none: 'ولا واحد'
  },
  owners: { title: 'المسؤولين', main: 'الاونر الاساسي' },
  questions: {
    limit: 'كم تبي الليمت',
    scan: 'وش النوع اللي تبيه',
    punishment: 'وش العقوبة اللي تبيها',
    userId: 'حط الايدي يالمزيون',
    enforce: 'من كم بالمية نعاقب',
    review: 'من كم بالمية نراجع',
    correlation: 'كم ثانية نربط صور العضو'
  },
  replies: {
    ownerAdded: 'ابشر ضفته لك',
    ownerRemoved: 'تم شلته',
    alreadyOwner: 'تراه اونر من قبل',
    notOwner: 'ذا مو اونر اصلا',
    mainOwnerStays: 'الاونر الاساسي ما ينشال',
    invalidId: 'الايدي ذا غلط',
    unknownUser: 'ما لقيت احد بالايدي ذا',
    noBots: 'ما ينفع تحط بوت',
    limitChanged: 'تممم عدلت لك الليمت',
    invalidLimit: (minimum, maximum) => `حط رقم من ${minimum} الى ${maximum}`,
    invalidOrder: 'حد المراجعة لازم يكون اقل من حد العقوبة',
    logsCreated: 'تممم زبطت لك اللوقات',
    logsExist: 'اللوقات متستبة من قبل',
    turnedOn: 'ابشر الحماية شغالة',
    turnedOff: 'خلاص طفيتها',
    saved: 'ابشر زبطتها لك',
    unchanged: 'هو كذا من قبل',
    denied: 'ياخي ما عندك صلاحية',
    notYourPanel: 'ذي اللوحة مو لك',
    failed: 'يوه فيه شي ما زبط',
    needPermissions: 'عطني صلاحيات اول',
    needLayer: 'لازم تخلي قراية النص او المطابقة البصرية',
    everyoneRole: 'ما ينفع تستثني الكل',
    referenceSaved: 'تممم حفظتها',
    referenceConflict: 'ما قدرت احفظها لانها تشبه صور من النوع الثاني',
    referenceMissing: 'الصورة ذي ما عاد لها بيانات'
  }
});
