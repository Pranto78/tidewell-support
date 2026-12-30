import { z } from "zod";

// Shared by the form and the server. Keep database and Node imports out of this file.
export const windows = ["08:00-12:00", "12:00-16:00", "16:00-19:00"] as const;
export const appliances = [
  "washing machine",
  "dishwasher",
  "electric dryer",
  "refrigerator",
  "freezer",
  "electric oven",
  "electric cooktop",
  "built-in microwave",
];
export const firstDay = "2026-12-02";
export const lastDay = "2026-12-31";
const officePhone = "(555) 010-0100";

export type Area = { name: string; zone: "A" | "B" };
export type Coverage = { areas: Area[]; former: string[] };
/** Open visit windows by date. Dates without an opening are left out. */
export type Openings = Record<string, string[]>;

export const formSchema = z.object({
  name: z
    .string()
    .trim()
    .max(90, "Please shorten the name.")
    .regex(/\S+\s+\S+/, "Enter your first and last name."),
  phone: z
    .string()
    .trim()
    .regex(/^[\d+(). -]{7,24}$/, "Enter a phone number we can call, using at least 7 digits.")
    .refine((p) => p.replace(/\D/g, "").length >= 7, "Enter a phone number with at least 7 digits."),
  address: z
    .string()
    .trim()
    .min(5, "Enter your house number and street.")
    .max(150, "Please shorten the address."),
  area: z.string().trim().min(1, "Choose your neighbourhood.").max(60, "Please shorten the neighbourhood."),
  appliance: z.string().refine((a) => appliances.includes(a), "Choose the appliance."),
  brand: z.string().trim().min(1, "Enter the brand.").max(60, "Please shorten the brand."),
  fault: z
    .string()
    .trim()
    .min(3, "Tell us briefly what’s wrong.")
    .max(300, "Please keep this under 300 characters."),
  day: z.iso.date("Choose a date."),
  window: z.enum(windows, "Choose a visit window."),
});
export type Details = z.infer<typeof formSchema>;
export type Field = keyof Details;
export type Draft = Partial<Details> & { confirm?: string; reschedule?: string };

export function exclusion(text: string) {
  if (/\b(gas(?:[- ]powered)?|propane)\b/i.test(text) && !/not gas|non-gas/i.test(text))
    return "We can’t service gas appliances. Please contact a licensed gas specialist.";
  if (/\b(vellmar|osterby)\b/i.test(text))
    return "Vellmar and Osterby repairs require factory certification. Please contact the manufacturer.";
  if (/dunmore|ashby/i.test(text))
    return "We no longer visit Dunmore or Ashby. The office reviews existing warranty claims individually.";
  if (
    /commercial|restaurant|counter[- ]?top|toaster|kettle|coffee (maker|machine)|air condition|television|\btv\b|blender/i.test(
      text,
    )
  )
    return "We don’t service that equipment. We handle listed household appliances, including built-in microwaves only.";
}

/** Reads neighbourhoods from the service-area document in the knowledge base. */
export function parseCoverage(document: string): Coverage {
  const coverage: Coverage = { areas: [], former: [] };
  for (const section of document.split(/^## /m).slice(1)) {
    const zone = section.match(/^Zone ([AB])\b/)?.[1] as Area["zone"] | undefined;
    if (zone)
      for (const [, name] of section.matchAll(/^- (.+)$/gm)) coverage.areas.push({ name: name.trim(), zone });
    else if (/^Areas we no longer serve/i.test(section))
      coverage.former = [...section.matchAll(/\*\*(.+?)\*\*/g)].map(([, name]) => name);
  }
  return coverage;
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/harbour/g, "harbor")
    .replace(/[^a-z]+/g, " ")
    .trim();

export function matchArea(text: string, { areas }: Coverage) {
  return areas.find((area) => plain(area.name) === plain(text));
}

export function areaProblem(text: string, coverage: Coverage) {
  if (matchArea(text, coverage)) return;
  const former = coverage.former.find((name) => plain(name) === plain(text));
  if (former)
    return `We no longer visit ${former}. If you have an existing warranty claim there, call ${officePhone}.`;
  return `We don’t visit ${text.trim()}. We cover ${coverage.areas.map((a) => a.name).join(", ")}.`;
}

export function fullAddress({ address, area }: Pick<Details, "address" | "area">) {
  return plain(address).endsWith(plain(area)) ? address : address + ", " + area;
}

const weekday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();

export function dayLabel(day: string, style: "long" | "short" = "long") {
  return new Date(day + "T00:00:00Z")
    .toLocaleDateString("en-GB", { weekday: style, day: "numeric", month: style, timeZone: "UTC" })
    .replace(",", "");
}

/** Why nobody visits on this date, whatever the appliance or neighbourhood. */
export function closedDay(day: string) {
  if (!z.iso.date().safeParse(day).success) return "Choose a valid date.";
  if (day === "2026-12-01")
    return `Same-day visits are arranged by phone. Call ${officePhone} or choose 2 December or later.`;
  if (day < firstDay || day > lastDay) return "Choose a date from 2 to 31 December 2026.";
  if (["2026-12-24", "2026-12-25", "2026-12-26"].includes(day)) return "We’re closed from 24 to 26 December.";
  if (weekday(day) === 0) return "We don’t visit on Sundays.";
}

export function closedWindow(day: string, window: string) {
  if (weekday(day) === 6 && window === windows[2]) return "There are no evening visits on Saturdays.";
}

/** Errors for the date and window fields. Pass openings once they are known. */
export function slotProblem(day: string, window: string, open?: Openings) {
  const problem: { day?: string; window?: string } = {};
  if (!day) return problem;
  const closed = closedDay(day);
  if (closed) problem.day = closed;
  else if (open && !open[day]?.length) problem.day = `No technician is available on ${dayLabel(day)}.`;
  if (window && problem.day) problem.window = `${window} is unavailable on this date.`;
  else if (window)
    problem.window =
      closedWindow(day, window) ??
      (open && !open[day].includes(window)
        ? `${window} is unavailable on ${dayLabel(day)}. Choose another time.`
        : undefined);
  return problem;
}

/** The next openings on or after a date, falling back to earlier ones. */
export function nextOpenings(open: Openings, from = firstDay, count = 3) {
  const slots = Object.keys(open)
    .sort()
    .flatMap((day) => open[day].map((window) => ({ day, window })));
  return [...slots.filter((s) => s.day >= from), ...slots.filter((s) => s.day < from)].slice(0, count);
}

export function visitErrors(values: Partial<Record<Field, string>>, coverage?: Coverage, open?: Openings) {
  const errors: Partial<Record<Field, string>> = {};
  const checked = formSchema.safeParse(values);
  for (const issue of checked.error?.issues ?? []) errors[issue.path[0] as Field] ??= issue.message;
  if (coverage?.areas.length) {
    if (!errors.area) errors.area = areaProblem(values.area!, coverage);
    if (!errors.address && matchArea(values.address!, coverage))
      errors.address = "Enter your house number and street.";
  }
  errors.brand ??= exclusion(values.brand ?? "");
  const slot = slotProblem(values.day ?? "", values.window ?? "", open);
  errors.day ??= slot.day;
  errors.window ??= slot.window;
  return errors;
}
