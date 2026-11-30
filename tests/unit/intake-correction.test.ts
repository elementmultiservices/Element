import { describe, expect, it, vi } from "vitest";

// The form module imports the staff server action; its server dependencies are not needed here.
vi.mock("@/actions/admin-intake", () => ({ correctIntakeAction: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("@/hooks/use-recaptcha", () => ({ useRecaptcha: vi.fn() }));
vi.mock("@/components/intake/signature-pad", () => ({ SignaturePad: vi.fn() }));
vi.mock("@/components/intake/face-capture", () => ({ FaceCapture: vi.fn() }));

import { blankRaw, rawFromData, toPayload } from "@/components/intake/intake-form";
import { intakeDataSchema, normalizeIntakeData, type IntakeData } from "@/lib/intake/schema";

const person = { middleInitial: "", ipPin: "", occupation: "", blind: "no", claimedByOther: "no", usCitizen: "yes" };
const taxpayer = {
  ...person,
  firstName: "Ana",
  lastName: "Núñez",
  ssn: "123-45-6789",
  dob: "1985-04-12",
  cellPhone: "(917) 555-0100",
  workPhone: "",
  email: "ana@example.com",
  street: "2330 Cambreleng Ave",
  apt: "3B",
  city: "Bronx",
  state: "NY",
  zip: "10458",
};
const base = {
  taxYear: "2025",
  preferredLanguage: "es",
  taxpayer,
  county: "Bronx",
  multiState: "no",
  housing: "rent",
  filingStatus: "mfj",
  maritalStatus: "married",
  spouse: { ...person, firstName: "Luis", lastName: "Pérez", ssn: "987-65-4321", dob: "1983-01-02", cellPhone: "", email: "" },
  hasDependents: "yes",
  dependents: [{ fullName: "Sofía Pérez", ssn: "111-22-3333", dob: "2015-09-30", relationship: "daughter", months: "11", student: "no", disabled: "no", claimable: "no" }],
  income: ["w2", "selfEmployment", "rental", "k1"],
  incomeDetails: { w2Employers: "2", tipsOvertime: "no", keepsRecords: "yes" },
  businessDescription: "Cleaning",
  otherIncome: "",
  deductions: ["childcare"],
  childcare: [{ provider: "ABC Kids", ein: "12-3456789", amount: "1500" }],
  questions: { irsLetter: "yes", movedState: "no", homeSale: "no", fullYearCoverage: "yes", foreignAccounts: "no" },
  questionDetails: { irsLetter: "CP2000 notice", movedState: "", homeSale: "", fullYearCoverage: "", foreignAccounts: "" },
  priorReturn: "yes",
  otherStateLastYear: "no",
  businesses: [
    {
      owner: "spouse",
      activity: "House cleaning",
      expenses: { supplies: "1200.50" },
      equipment: "yes",
      assets: [{ description: "Vacuum", cost: "300", pct: "100" }],
      records: ["invoices"],
    },
  ],
  scheduleE: {
    owner: "both",
    properties: [{ address: "12 Main St", rentPerMonth: "1800" }],
    k1s: [{ entity: "Smith LLC", ein: "12-3456789", basis: "100" }],
  },
  refund: { method: "direct", bankName: "Chase", routing: "021000021", account: "123456789", accountType: "checking" },
  referral: "google",
  referralOther: "",
  notes: "Call after 5pm",
};

/** As stored: validated by the schema, then read back through normalizeIntakeData. */
function stored(input: unknown): IntakeData {
  const parsed = intakeDataSchema.safeParse(input);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues.slice(0, 3)));
  return normalizeIntakeData(JSON.parse(JSON.stringify(parsed.data)) as IntakeData);
}

const reopen = (data: IntakeData) => rawFromData(data, blankRaw(2025, "es", { firstName: "", lastName: "", email: "" }));

describe("staff corrections of an intake form", () => {
  it("reopens stored answers and saves them back unchanged", () => {
    const data = stored(base);
    const again = intakeDataSchema.parse(toPayload(reopen(data)));
    expect(normalizeIntakeData(again)).toEqual(data);
  });

  it("reopens a form without spouse, dependents, businesses nor rentals", () => {
    const data = stored({ ...base, filingStatus: "single", maritalStatus: "single", spouse: null, hasDependents: "no", dependents: [], income: ["w2"], businesses: [], scheduleE: null, refund: { method: "check" } });
    const raw = reopen(data);
    expect(raw.spouse.firstName).toBe("");
    expect(raw.refund.routing).toBe("");
    expect(normalizeIntakeData(intakeDataSchema.parse(toPayload(raw)))).toEqual(data);
  });

  it("applies a correction", () => {
    const raw = reopen(stored(base));
    raw.taxpayer.lastName = "Núñez Gómez";
    raw.dependents[0]!.ssn = "111-22-4444";
    const again = intakeDataSchema.parse(toPayload(raw));
    expect(again.taxpayer.lastName).toBe("Núñez Gómez");
    expect(again.dependents[0]!.ssn).toBe("111-22-4444");
    expect(again.dependents[0]!.months).toBe(11);
  });
});
