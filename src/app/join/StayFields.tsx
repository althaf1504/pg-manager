"use client";
import { useState } from "react";

export default function StayFields({ today }: { today: string }) {
  const [stay, setStay] = useState("long");
  return (
    <div className="grid">
      <label>Joining date<input name="join" type="date" required defaultValue={today} /></label>
      <label>How long will you stay?
        <select name="stay" value={stay} onChange={e => setStay(e.target.value)}>
          <option value="long">Long term (monthly)</option><option value="short">A few days</option>
        </select>
      </label>
      {stay === "short" && <label>Number of days<input name="days" type="number" min={1} max={60} defaultValue={5} required /></label>}
    </div>
  );
}
