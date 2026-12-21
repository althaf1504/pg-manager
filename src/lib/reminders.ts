/* Today's reminders: who needs a rent message today, and the message in the tenant's language.
   heads-up  rent falls due within the PG's "days before" window (3 by default) and isn't paid yet
   overdue   rent is still unpaid on the second day after its due date. The day after the due date is a
             buffer, because owners often enter a payment a day late. Due on the 5th: first overdue on the 7th.
   Short daily stays get no reminders; they are usually paid on arrival. */
import { addM, dn, due, inr, p2, type Payment, type Stay } from "./rent.ts";
import { dueDay, dues } from "./dues.ts";

export type Lang = "en" | "hi" | "te" | "ta" | "kn";
export const LANGS: Record<Lang, string> = { en: "English", hi: "हिन्दी (Hindi)", te: "తెలుగు (Telugu)", ta: "தமிழ் (Tamil)", kn: "ಕನ್ನಡ (Kannada)" };
export const isLang = (s: unknown): s is Lang => typeof s === "string" && s in LANGS;

export type Kind = "heads-up" | "overdue";
export type Due = { kind: Kind; ym: string; date: string; amount: number; hasEarlier: boolean; days: number };

export const BUFFER_DAYS = 1;
const dateOf = (t: Stay, ym: string, pgDueDay: number) => ym + "-" + p2(dueDay(t, ym, pgDueDay));

/* What, if anything, to remind this tenant about today. days: days until the due date (heads-up)
   or days since it (overdue). */
export function reminderDue(t: Stay, pays: Payment[], today: string, pgDueDay: number, daysBefore = 3): Due | null {
  if (t.plan === "daily" || !t.join || t.join > today || (t.leave && t.leave <= today)) return null;
  const ym = today.slice(0, 7), r = dues(t, ym, pays, today, pgDueDay), date = dateOf(t, ym, pgDueDay);
  const passed = (d: string) => dn(today) - dn(d) > BUFFER_DAYS;

  // overdue this month: the due date (on or after joining) is past the buffer and money is owed
  if (r.balance > 0 && t.join <= date && passed(date))
    return { kind: "overdue", ym, date, amount: r.balance, hasEarlier: r.earlier > 0, days: dn(today) - dn(date) };
  // overdue from an earlier month, while this month's rent isn't due yet
  const owedBefore = Math.min(r.balance, r.earlier);
  if (owedBefore > 0) {
    const prev = addM(ym, -1), pdate = dateOf(t, prev, pgDueDay);
    if (passed(pdate)) return { kind: "overdue", ym: prev, date: pdate, amount: owedBefore, hasEarlier: r.earlier > due(t, prev, today), days: dn(today) - dn(pdate) };
  }
  // heads-up: the next due date on or after today, if it is close enough
  const next = date >= today && t.join <= date ? ym : addM(ym, 1), ndate = next === ym ? date : dateOf(t, next, pgDueDay);
  const gap = dn(ndate) - dn(today);
  if (gap < 0 || gap > daysBefore || ndate < t.join || (t.leave && ndate >= t.leave)) return null;
  const n = next === ym ? r : dues(t, next, pays, today, pgDueDay);
  if (n.due <= 0 || n.balance <= 0) return null;
  return { kind: "heads-up", ym: next, date: ndate, amount: n.balance, hasEarlier: n.earlier > 0, days: gap };
}

type Parts = { name: string; pg: string; amount: string; month: string; date: string; earlier: boolean; fee: string; link: string };
type Lines = { headsUp: (p: Parts) => string; overdue: (p: Parts) => string; earlier: string; feeBefore: (f: string) => string;
  feeAfter: (f: string) => string; link: (l: string) => string; thanks: string; ignore: string };

/* The owner sends these from their own WhatsApp; wording is plain and polite. */
const T: Record<Lang, Lines> = {
  en: {
    headsUp: p => `Hi ${p.name}, a friendly reminder from ${p.pg}: your rent of ${p.amount} for ${p.month}${p.earlier ? T.en.earlier : ""} is due on ${p.date}.`,
    overdue: p => `Hi ${p.name}, this is a reminder from ${p.pg}: your rent of ${p.amount} for ${p.month}${p.earlier ? T.en.earlier : ""} was due on ${p.date} and is still unpaid. Please pay it soon.`,
    earlier: " (including earlier dues)",
    feeBefore: f => ` A late fee of ${f} applies if it is paid after the due date.`,
    feeAfter: f => ` A late fee of ${f} applies as per PG rules.`,
    link: l => ` Pay or see your payments here: ${l}`,
    thanks: " Thank you.",
    ignore: " If you have already paid, please ignore this message.",
  },
  hi: {
    headsUp: p => `नमस्ते ${p.name}, ${p.pg} की ओर से याद दिलाना: ${p.month} का आपका किराया ${p.amount}${p.earlier ? T.hi.earlier : ""}, ${p.date} को देना है।`,
    overdue: p => `नमस्ते ${p.name}, ${p.pg} की ओर से याद दिलाना: ${p.month} का आपका किराया ${p.amount}${p.earlier ? T.hi.earlier : ""}, ${p.date} को देना था और अभी बाकी है। कृपया जल्द भुगतान करें।`,
    earlier: " (पिछला बकाया मिलाकर)",
    feeBefore: f => ` तय तारीख के बाद भुगतान करने पर ${f} विलंब शुल्क लगेगा।`,
    feeAfter: f => ` PG के नियमों के अनुसार ${f} विलंब शुल्क लगेगा।`,
    link: l => ` यहाँ भुगतान करें या अपने भुगतान देखें: ${l}`,
    thanks: " धन्यवाद।",
    ignore: " अगर आप भुगतान कर चुके हैं, तो कृपया इस संदेश को अनदेखा करें।",
  },
  te: {
    headsUp: p => `నమస్కారం ${p.name}, ${p.pg} నుండి గుర్తు చేస్తున్నాము: ${p.month} మీ అద్దె ${p.amount}${p.earlier ? T.te.earlier : ""}, ${p.date} నాటికి చెల్లించాలి.`,
    overdue: p => `నమస్కారం ${p.name}, ${p.pg} నుండి గుర్తు చేస్తున్నాము: ${p.month} మీ అద్దె ${p.amount}${p.earlier ? T.te.earlier : ""}, ${p.date} నాటికి చెల్లించాల్సి ఉంది, ఇంకా చెల్లించలేదు. దయచేసి త్వరగా చెల్లించండి.`,
    earlier: " (పాత బకాయిలతో కలిపి)",
    feeBefore: f => ` గడువు తేదీ తర్వాత చెల్లిస్తే ${f} ఆలస్య రుసుము వర్తిస్తుంది.`,
    feeAfter: f => ` PG నియమాల ప్రకారం ${f} ఆలస్య రుసుము వర్తిస్తుంది.`,
    link: l => ` ఇక్కడ చెల్లించండి లేదా మీ చెల్లింపులు చూడండి: ${l}`,
    thanks: " ధన్యవాదాలు.",
    ignore: " మీరు ఇప్పటికే చెల్లించి ఉంటే, దయచేసి ఈ సందేశాన్ని పట్టించుకోకండి.",
  },
  ta: {
    headsUp: p => `வணக்கம் ${p.name}, ${p.pg} இலிருந்து நினைவூட்டல்: ${p.month} உங்கள் வாடகை ${p.amount}${p.earlier ? T.ta.earlier : ""}, ${p.date} அன்று செலுத்த வேண்டும்.`,
    overdue: p => `வணக்கம் ${p.name}, ${p.pg} இலிருந்து நினைவூட்டல்: ${p.month} உங்கள் வாடகை ${p.amount}${p.earlier ? T.ta.earlier : ""}, ${p.date} அன்று செலுத்த வேண்டியது, இன்னும் செலுத்தப்படவில்லை. தயவுசெய்து விரைவில் செலுத்துங்கள்.`,
    earlier: " (முந்தைய நிலுவை உட்பட)",
    feeBefore: f => ` கடைசி தேதிக்குப் பிறகு செலுத்தினால் ${f} தாமதக் கட்டணம் விதிக்கப்படும்.`,
    feeAfter: f => ` PG விதிகளின்படி ${f} தாமதக் கட்டணம் விதிக்கப்படும்.`,
    link: l => ` இங்கே செலுத்தலாம் அல்லது உங்கள் கட்டணங்களைப் பார்க்கலாம்: ${l}`,
    thanks: " நன்றி.",
    ignore: " ஏற்கனவே செலுத்தியிருந்தால், இந்தச் செய்தியைப் புறக்கணிக்கவும்.",
  },
  kn: {
    headsUp: p => `ನಮಸ್ಕಾರ ${p.name}, ${p.pg} ಇಂದ ನೆನಪಿಸುತ್ತಿದ್ದೇವೆ: ${p.month} ನಿಮ್ಮ ಬಾಡಿಗೆ ${p.amount}${p.earlier ? T.kn.earlier : ""}, ${p.date} ರಂದು ಪಾವತಿಸಬೇಕು.`,
    overdue: p => `ನಮಸ್ಕಾರ ${p.name}, ${p.pg} ಇಂದ ನೆನಪಿಸುತ್ತಿದ್ದೇವೆ: ${p.month} ನಿಮ್ಮ ಬಾಡಿಗೆ ${p.amount}${p.earlier ? T.kn.earlier : ""}, ${p.date} ರಂದು ಪಾವತಿಸಬೇಕಿತ್ತು, ಇನ್ನೂ ಪಾವತಿಯಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಬೇಗ ಪಾವತಿಸಿ.`,
    earlier: " (ಹಿಂದಿನ ಬಾಕಿ ಸೇರಿ)",
    feeBefore: f => ` ಕೊನೆಯ ದಿನಾಂಕದ ನಂತರ ಪಾವತಿಸಿದರೆ ${f} ತಡ ಶುಲ್ಕ ಅನ್ವಯಿಸುತ್ತದೆ.`,
    feeAfter: f => ` PG ನಿಯಮಗಳ ಪ್ರಕಾರ ${f} ತಡ ಶುಲ್ಕ ಅನ್ವಯಿಸುತ್ತದೆ.`,
    link: l => ` ಇಲ್ಲಿ ಪಾವತಿಸಿ ಅಥವಾ ನಿಮ್ಮ ಪಾವತಿಗಳನ್ನು ನೋಡಿ: ${l}`,
    thanks: " ಧನ್ಯವಾದಗಳು.",
    ignore: " ನೀವು ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ, ದಯವಿಟ್ಟು ಈ ಸಂದೇಶವನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ.",
  },
};

const fmt = (lang: Lang, s: string, o: Intl.DateTimeFormatOptions) =>
  new Date(s + "T00:00:00Z").toLocaleDateString(lang + "-IN", { ...o, timeZone: "UTC" });

/* The reminder text. lateFee 0 leaves the fee line out; link "" leaves the pay link out. */
export function reminderText(lang: Lang, d: Due, name: string, pg: string, lateFee: number, link: string) {
  const L = T[lang] ?? T.en;
  const p: Parts = { name, pg, amount: inr(d.amount), earlier: d.hasEarlier, fee: inr(lateFee), link,
    month: fmt(lang, d.ym + "-01", { month: "long", year: "numeric" }), date: fmt(lang, d.date, { day: "numeric", month: "long" }) };
  const head = d.kind === "overdue" ? L.overdue(p) : L.headsUp(p);
  const fee = lateFee > 0 ? (d.kind === "overdue" ? L.feeAfter(p.fee) : L.feeBefore(p.fee)) : "";
  return head + fee + (link ? L.link(link) : "") + (d.kind === "overdue" ? L.ignore : "") + L.thanks;
}

/* Reminded recently enough that the list leaves them unticked: within the last 2 days. */
export const recentlyReminded = (last: string | null | undefined, today: string) => !!last && dn(today) - dn(last) < 3 && last <= today;
