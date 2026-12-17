import { compatibleUnits, convertQuantity, isMeasureUnit, measureUnits, type MeasureUnit } from "@pizzaos/domain";
import { useState } from "react";

/** The alternate unit is a display preference. Recipes always store warehouse quantities. */
export function DoseField({ label, unit = "pz", value, onChange }: {
  label: string; unit?: MeasureUnit; value: number | null; onChange: (dose: number | null) => void;
}) {
  const [selected, select] = useState(unit);
  const [invalid, setInvalid] = useState<string>();
  const display = compatibleUnits(unit, selected) && (value === null || convertQuantity(value, unit, selected) !== undefined) ? selected : unit;
  return <>
    <label>{label}<input type="number" min="0.001" step="0.001" inputMode="decimal" placeholder="Da verificare"
      value={invalid ?? (value === null ? "" : convertQuantity(value, unit, display))} onChange={event => {
        const input = event.currentTarget;
        const dose = input.value === "" ? null : convertQuantity(Number(input.value), display, unit);
        const message = dose === undefined ? "Dose non rappresentabile con tre decimali." : "";
        input.setCustomValidity(message);
        setInvalid(message ? input.value : undefined);
        if (dose !== undefined) onChange(dose);
        else input.reportValidity();
      }} /></label>
    <label>Unità della dose<select aria-label={`Unità della dose · ${label}`} value={display} disabled={invalid !== undefined}
      onChange={event => { if (isMeasureUnit(event.target.value)) select(event.target.value); }}>
      {measureUnits.filter(other => compatibleUnits(unit, other)).map(other =>
        <option key={other} disabled={value !== null && convertQuantity(value, unit, other) === undefined}>{other}</option>)}
    </select></label>
  </>;
}
