import { useMemo, useState } from "react";
import type { BallRecordUI, BatterStatsUI, BowlerStatsUI } from "../../types/match.ts";

export interface ScorecardViewProps {
  balls: BallRecordUI[];
  cycle: number;
  teamA: string;
  teamB: string;
  activeInnings: 1 | 2;
}

interface ComputedInnings {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  extras: { total: number; wides: number; noBalls: number; byes: number; legByes: number };
  batters: BatterStatsUI[];
  bowlers: BowlerStatsUI[];
  fallOfWickets: Array<{ no: number; score: number; over: string; dismissed: string; type: string }>;
}

function fmtOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function computeInningsDetail(
  allBalls: BallRecordUI[],
  cycle: number,
  innings: 1 | 2
): ComputedInnings {
  const scoped = allBalls
    .filter((b) => b.cycle === cycle && b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  const batterMap = new Map<string, BatterStatsUI>();
  const bowlerMap = new Map<string, BowlerStatsUI>();
  const fallOfWickets: ComputedInnings["fallOfWickets"] = [];

  for (const ball of scoped) {
    runs += ball.runsBat + ball.extras;
    extras.total += ball.extras;
    if (ball.extraType === "wide") extras.wides += ball.extras;
    else if (ball.extraType === "noball") extras.noBalls += ball.extras;
    else if (ball.extraType === "bye") extras.byes += ball.extras;
    else if (ball.extraType === "legbye") extras.legByes += ball.extras;
    if (ball.isLegal) legalBalls += 1;

    let bat = batterMap.get(ball.batter);
    if (!bat) {
      bat = { name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null };
      batterMap.set(ball.batter, bat);
    }
    bat.runs += ball.runsBat;
    if (ball.extraType !== "wide") bat.balls += 1;
    if (ball.runsBat === 4) bat.fours += 1;
    if (ball.runsBat === 6) bat.sixes += 1;

    let bowl = bowlerMap.get(ball.bowler);
    if (!bowl) {
      bowl = { name: ball.bowler, legalBalls: 0, overs: "0.0", runsConceded: 0, wickets: 0, wides: 0, noBalls: 0 };
      bowlerMap.set(ball.bowler, bowl);
    }
    if (ball.isLegal) bowl.legalBalls += 1;
    bowl.runsConceded += ball.runsBat + (ball.extraType === "wide" || ball.extraType === "noball" ? ball.extras : 0);
    if (ball.extraType === "wide") bowl.wides += ball.extras;
    if (ball.extraType === "noball") bowl.noBalls += 1;

    if (ball.wicket) {
      wickets += 1;
      const dismissedName = ball.dismissed ?? ball.batter;
      const dBat = batterMap.get(dismissedName);
      if (dBat) {
        dBat.out = true;
        dBat.dismissal = ball.wicketType ?? "out";
      }
      if (ball.wicketType !== "run_out") bowl.wickets += 1;
      fallOfWickets.push({
        no: wickets,
        score: runs,
        over: fmtOvers(legalBalls),
        dismissed: dismissedName,
        type: (ball.wicketType ?? "out").replace("_", " "),
      });
    }
  }

  for (const bowl of bowlerMap.values()) {
    bowl.overs = fmtOvers(bowl.legalBalls);
  }

  return {
    runs,
    wickets,
    legalBalls,
    overs: fmtOvers(legalBalls),
    extras,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    fallOfWickets,
  };
}

export function ScorecardView({
  balls,
  cycle,
  teamA,
  teamB,
  activeInnings,
}: ScorecardViewProps) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(activeInnings);
  const data = useMemo(
    () => computeInningsDetail(balls, cycle, selectedInnings),
    [balls, cycle, selectedInnings]
  );

  const battingTeam = selectedInnings === 1 ? teamA : teamB;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#F8FAFC]">Scorecard</h2>
          <p className="text-xs text-[#94A3B8]">
            Cycle {cycle} • Full batting, bowling &amp; fall of wickets
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[#243247] bg-[#151F30] p-1">
          {([1, 2] as const).map((inn) => (
            <button
              key={inn}
              type="button"
              onClick={() => setSelectedInnings(inn)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedInnings === inn
                  ? "bg-[#22C55E] text-[#0B1220]"
                  : "text-[#94A3B8] hover:text-[#F8FAFC]"
              }`}
            >
              Inn {inn}: {inn === 1 ? teamA : teamB}
            </button>
          ))}
        </div>
      </div>

      {/* Innings summary strip */}
      <div className="kb-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="text-xs text-[#94A3B8]">{battingTeam} Innings</p>
          <p className="text-2xl font-extrabold text-[#F8FAFC] tabular-nums">
            {data.runs}/{data.wickets}{" "}
            <span className="text-sm font-medium text-[#94A3B8]">
              ({data.overs} ov)
            </span>
          </p>
        </div>
        <div className="text-xs text-[#94A3B8] tabular-nums">
          <strong className="text-[#F8FAFC]">Extras: {data.extras.total}</strong>{" "}
          (wd {data.extras.wides}, nb {data.extras.noBalls}, b {data.extras.byes}, lb{" "}
          {data.extras.legByes})
        </div>
      </div>

      {/* Batting Table */}
      <section className="kb-card overflow-hidden">
        <div className="border-b border-slate-800 px-4 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
            Batting
          </h3>
        </div>
        {data.batters.length === 0 ? (
          <p className="p-6 text-center text-xs text-[#94A3B8]">
            No batting deliveries recorded yet for Innings {selectedInnings}.
          </p>
        ) : (
          <div className="overflow-x-auto kb-scrollbar">
            <table className="w-full min-w-[360px] text-left text-xs">
              <thead className="bg-[#1D293B]/60 text-[#94A3B8]">
                <tr>
                  <th className="px-2.5 sm:px-4 py-2.5 font-medium">Batter</th>
                  <th className="px-1.5 sm:px-3 py-2.5 font-medium">Status</th>
                  <th className="px-1.5 sm:px-3 py-2.5 text-right font-medium">R</th>
                  <th className="px-1.5 sm:px-3 py-2.5 text-right font-medium">B</th>
                  <th className="px-1.5 sm:px-3 py-2.5 text-right font-medium">4s</th>
                  <th className="px-1.5 sm:px-3 py-2.5 text-right font-medium">6s</th>
                  <th className="px-2.5 sm:px-4 py-2.5 text-right font-medium">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.batters.map((b) => {
                  const sr = b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : "0.0";
                  return (
                    <tr key={b.name} className="hover:bg-[#1D293B]/40">
                      <td className="px-2.5 sm:px-4 py-2.5 font-semibold text-[#F8FAFC] whitespace-nowrap">{b.name}</td>
                      <td className="px-1.5 sm:px-3 py-2.5 capitalize text-[#94A3B8] whitespace-nowrap">
                        {b.out ? (b.dismissal ?? "out").replace("_", " ") : (
                          <span className="text-[#22C55E]">not out</span>
                        )}
                      </td>
                      <td className="px-1.5 sm:px-3 py-2.5 text-right font-bold text-[#F8FAFC] tabular-nums">{b.runs}</td>
                      <td className="px-1.5 sm:px-3 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.balls}</td>
                      <td className="px-1.5 sm:px-3 py-2.5 text-right text-sky-300 tabular-nums">{b.fours}</td>
                      <td className="px-1.5 sm:px-3 py-2.5 text-right text-purple-300 tabular-nums">{b.sixes}</td>
                      <td className="px-2.5 sm:px-4 py-2.5 text-right text-[#94A3B8] tabular-nums">{sr}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bowling Table */}
      <section className="kb-card overflow-hidden">
        <div className="border-b border-slate-800 px-4 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
            Bowling
          </h3>
        </div>
        {data.bowlers.length === 0 ? (
          <p className="p-6 text-center text-xs text-[#94A3B8]">
            No bowling deliveries recorded yet for Innings {selectedInnings}.
          </p>
        ) : (
          <div className="overflow-x-auto kb-scrollbar">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead className="bg-[#1D293B]/60 text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Bowler</th>
                  <th className="px-3 py-2.5 text-right font-medium">O</th>
                  <th className="px-3 py-2.5 text-right font-medium">R</th>
                  <th className="px-3 py-2.5 text-right font-medium">W</th>
                  <th className="px-3 py-2.5 text-right font-medium">Econ</th>
                  <th className="px-3 py-2.5 text-right font-medium">WD</th>
                  <th className="px-4 py-2.5 text-right font-medium">NB</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.bowlers.map((b) => {
                  const econ =
                    b.legalBalls > 0
                      ? (b.runsConceded / (b.legalBalls / 6)).toFixed(2)
                      : "0.00";
                  return (
                    <tr key={b.name} className="hover:bg-[#1D293B]/40">
                      <td className="px-4 py-2.5 font-semibold text-[#F8FAFC]">{b.name}</td>
                      <td className="px-3 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.overs}</td>
                      <td className="px-3 py-2.5 text-right text-[#F8FAFC] tabular-nums">{b.runsConceded}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-[#22C55E] tabular-nums">{b.wickets}</td>
                      <td className="px-3 py-2.5 text-right text-[#94A3B8] tabular-nums">{econ}</td>
                      <td className="px-3 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.wides}</td>
                      <td className="px-4 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.noBalls}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Fall of Wickets */}
      <section className="kb-card p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC] mb-3">
          Fall of Wickets
        </h3>
        {data.fallOfWickets.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No wickets fallen in this innings.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {data.fallOfWickets.map((fow) => (
              <span
                key={fow.no}
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-100 tabular-nums"
              >
                <strong>
                  {fow.no}-{fow.score}
                </strong>{" "}
                ({fow.dismissed}, {fow.over} ov)
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
