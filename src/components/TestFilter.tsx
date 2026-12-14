import { ui } from "./ui";

type TestOption = { id: number; title: string; subject: string | null };

/** The subjects of these tests, A → Z. */
export const subjectsOf = (list: { subject: string | null }[]) =>
  [...new Set(list.map((x) => x.subject).filter((s): s is string => Boolean(s)))].sort((a, b) => a.localeCompare(b));

/** Options of a test menu, under their subjects when there is more than one. */
export function TestOptions({ list }: { list: TestOption[] }) {
  const subjects = subjectsOf(list);
  const options = (of: TestOption[]) =>
    of.map((x) => (
      <option key={x.id} value={x.id}>
        {x.title}
      </option>
    ));
  if (subjects.length < 2) return options(list);
  return (
    <>
      {subjects.map((s) => (
        <optgroup key={s} label={s}>
          {options(list.filter((x) => x.subject === s))}
        </optgroup>
      ))}
      {options(list.filter((x) => !x.subject))}
    </>
  );
}

/** The subject menu of a filter form; nothing while there is only one subject to choose from. */
export function SubjectSelect({ id, list, value, label, all }: { id: string; list: TestOption[]; value: string | null; label: string; all: string }) {
  const subjects = subjectsOf(list);
  if (subjects.length < 2 && !value) return null;
  return (
    <div className="min-w-44">
      <label htmlFor={id} className={ui.label}>
        {label}
      </label>
      <select id={id} name="subject" defaultValue={value ?? ""} className={ui.input}>
        <option value="">{all}</option>
        {[...new Set([...subjects, ...(value ? [value] : [])])].map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    </div>
  );
}
