"use client";

import { useState } from "react";
import { ART } from "@/config/assets";
import { costPico } from "@/config/network";
import { BookIcon, BracketsIcon, CupIcon, PenIcon } from "@/components/site/Icons";

/* Example jobs with typical sizes. The cost is worked out from the price list; nothing here is a measurement or somebody's use. */
const JOBS = {
  Write: { icon: PenIcon, list: [["Answer an email", 320, 180], ["Shorten a paragraph", 260, 90], ["Product blurb", 180, 160], ["Meeting invitation", 120, 110], ["Friendlier wording", 210, 190], ["Five headlines", 150, 80], ["Birthday lines", 90, 140], ["Cover letter draft", 600, 420], ["Release notes", 700, 300], ["Slogan ideas", 110, 120]] },
  Read: { icon: BookIcon, list: [["Sum up two pages", 1500, 260], ["Find the deadline", 1200, 40], ["Three key points", 1800, 150], ["Explain a clause", 900, 280], ["Sort feedback", 2400, 200], ["Compare two texts", 2600, 320], ["Pull out names", 1400, 120], ["Simple words", 800, 420], ["Title for a text", 1100, 20], ["Questions to ask", 1300, 210]] },
  Code: { icon: BracketsIcon, list: [["Explain a function", 700, 350], ["Write a regex", 160, 90], ["Unit test draft", 900, 600], ["Name a variable", 200, 30], ["Read an error", 650, 260], ["SQL from a sentence", 340, 120], ["Commit message", 1200, 60], ["Bash one-liner", 140, 70], ["Comment a file", 1900, 500], ["JSON to a table", 800, 420]] },
  Daily: { icon: CupIcon, list: [["Translate a note", 240, 230], ["Dinner from leftovers", 130, 320], ["Packing list", 100, 220], ["Explain a word", 60, 110], ["Plan a Saturday", 160, 300], ["Quiz questions", 140, 260], ["Fix my grammar", 280, 270], ["Gift ideas", 120, 190], ["Unit conversion", 70, 50], ["Bedtime story", 110, 700]] },
} as const;
type Kind = keyof typeof JOBS;

function Row({ jobs, kind, back, shown }: { jobs: readonly (readonly [string, number, number])[]; kind: Kind; back?: boolean; shown: number }) {
  const Icon = JOBS[kind].icon;
  const cards = [...jobs, ...jobs];
  return (
    <ul className={`belt-row ${back ? "back" : ""}`}>
      {[...cards, ...cards].map(([name, input, output], i) => (
        <li className="tile" key={i} aria-hidden={i >= shown}>
          <span className="top"><Icon size={18} /><b>{(input + output).toLocaleString("en-US")} tok</b></span>
          <strong>{name}</strong>
          <small>{(costPico(input, output) / 1e12).toFixed(5)} USDG</small>
          <img src={ART.walkers[(i + (back ? 2 : 0)) % 4]} alt="" width={240} height={300} loading="lazy" />
        </li>
      ))}
    </ul>
  );
}

export function Belt() {
  const [kind, setKind] = useState<Kind>("Write");
  const list = JOBS[kind].list;
  return (
    <>
      <div className="col tabs" role="tablist" aria-label="Kind of job">
        {(Object.keys(JOBS) as Kind[]).map((k) => <button key={k} type="button" role="tab" id={`job-${k}`} aria-controls="jobs" aria-selected={k === kind} onClick={() => setKind(k)}>{k}</button>)}
      </div>
      <div className="belt" id="jobs" role="tabpanel" aria-labelledby={`job-${kind}`}>
        <Row jobs={list.slice(0, 5)} kind={kind} shown={5} />
        <Row jobs={list.slice(5)} kind={kind} shown={5} back />
      </div>
    </>
  );
}
