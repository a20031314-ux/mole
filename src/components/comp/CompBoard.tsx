import { champion, compState, groupName, isPlayed, roundName, standings, type Competition, type Match } from "@/lib/comp/rules";

/**
 * 대회 판 — 관리자 화면(누르면 결과 넣기)과 공개 링크(보기만)가 같이 쓴다.
 * 우승 → 본선 토너먼트(라운드마다 열) → 조마다 순위표 + 라운드별 경기.
 */
export function CompBoard({ comp, onMatch }: { comp: Competition; onMatch?: (match: Match) => void }) {
  const names = new Map(comp.players.map((p) => [p.id, p.name]));
  const teams = new Map(comp.players.map((p) => [p.id, p.team]));
  const ko = comp.matches.filter((m) => m.stage === "ko");
  const winner = champion(comp);

  return (
    <div className="space-y-5">
      {winner && (
        <section className="flex items-baseline justify-between gap-3 rounded-2xl border border-marigold/60 bg-marigold/10 px-4 py-3">
          <span className="text-[14px] text-muted">우승</span>
          <span className="text-[22px] font-semibold">
            {names.get(winner)}
            {teams.get(winner) && <span className="ml-2 text-[14px] font-normal text-muted">{teams.get(winner)}</span>}
          </span>
        </section>
      )}
      {ko.length > 0 && <Bracket matches={ko} names={names} teams={teams} onMatch={onMatch} />}
      {comp.groups.map((ids, g) => (
        <GroupBlock key={g} title={comp.format === "league" ? "리그" : groupName(g)} ids={ids} matches={comp.matches.filter((m) => m.stage === "group" && m.group === g)} names={names} teams={teams} onMatch={onMatch} />
      ))}
    </div>
  );
}

type Names = Map<string, string>;

function Bracket({ matches, names, teams, onMatch }: { matches: Match[]; names: Names; teams: Names; onMatch?: (m: Match) => void }) {
  const rounds = Math.max(...matches.map((m) => m.round));
  const columns = Array.from({ length: rounds }, (_, i) => matches.filter((m) => m.round === i + 1));
  return (
    <section className="space-y-2">
      <h3 className="text-[15px] text-muted">토너먼트</h3>
      <div className="-mx-1 overflow-x-auto px-1 pb-2">
        <div className="flex min-w-max gap-3">
          {columns.map((list, i) => (
            <div key={i} className="flex w-40 flex-col sm:w-48">
              <p className="pb-2 text-center text-[13px] text-muted">{roundName(i + 1, rounds)}</p>
              <div className="flex flex-1 flex-col justify-around gap-2">
                {list.map((m) => (
                  <MatchCard key={m.id} match={m} names={names} teams={teams} onMatch={onMatch} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function MatchCard({ match, names, teams, onMatch }: { match: Match; names: Names; teams: Names; onMatch?: (m: Match) => void }) {
  const ready = Boolean(match.a && match.b) && !match.bye;
  const played = isPlayed(match);
  const row = (id: string | null, score: number | null) => {
    const won = played && match.winner !== null && match.winner === id;
    return (
      <div className={`flex items-center justify-between gap-2 px-3 py-1.5 ${won ? "font-semibold text-marigold" : id ? "" : "text-muted"}`}>
        <span className="min-w-0 truncate text-[14px]">
          {id ? names.get(id) : match.bye ? "부전승" : "-"}
          {id && teams.get(id) && <span className="ml-1.5 text-[11px] font-normal text-muted">{teams.get(id)}</span>}
        </span>
        <span className="text-[14px]">{score ?? ""}</span>
      </div>
    );
  };
  const body = (
    <>
      {row(match.a, match.sa)}
      <div className="border-t border-line" />
      {row(match.b, match.sb)}
    </>
  );
  const frame = `w-full overflow-hidden rounded-xl border text-left ${played ? "border-line" : ready ? "border-marigold/50" : "border-line/60"}`;
  return onMatch && ready ? (
    <button className={`${frame} transition hover:border-marigold`} onClick={() => onMatch(match)}>
      {body}
    </button>
  ) : (
    <div className={frame}>{body}</div>
  );
}

function GroupBlock({ title, ids, matches, names, teams, onMatch }: { title: string; ids: string[]; matches: Match[]; names: Names; teams: Names; onMatch?: (m: Match) => void }) {
  const table = standings(ids, matches, names);
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  const left = matches.filter((m) => !isPlayed(m)).length;
  return (
    <section className="space-y-3 rounded-2xl border border-line p-4">
      <div className="flex items-baseline justify-between">
        <h3 className="font-serif text-[20px]">{title}</h3>
        <span className="text-[13px] text-muted">{left ? `남은 경기 ${left}` : "끝"}</span>
      </div>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full text-[14px]">
          <thead>
            <tr className="text-[12px] text-muted">
              <th className="w-8 py-1 text-left font-normal">#</th>
              <th className="py-1 text-left font-normal" />
              {["경기", "승", "무", "패", "득실", "승점"].map((h) => (
                <th key={h} className="px-1.5 py-1 text-right font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {table.map((r) => (
              <tr key={r.player}>
                <td className="py-1.5 text-muted">{r.rank}</td>
                <td className="max-w-40 truncate py-1.5">
                  {names.get(r.player)}
                  {teams.get(r.player) && <span className="ml-1.5 text-[12px] text-muted">{teams.get(r.player)}</span>}
                </td>
                <td className="px-1.5 text-right text-muted">{r.played}</td>
                <td className="px-1.5 text-right">{r.win}</td>
                <td className="px-1.5 text-right">{r.draw}</td>
                <td className="px-1.5 text-right">{r.loss}</td>
                <td className="px-1.5 text-right text-muted">{r.diff > 0 ? `+${r.diff}` : r.diff}</td>
                <td className="px-1.5 text-right font-semibold">{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-2">
        {rounds.map((round) => (
          <div key={round} className="space-y-1">
            <p className="text-[12px] text-muted">{round}라운드</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {matches
                .filter((m) => m.round === round)
                .map((m) => (
                  <MatchCard key={m.id} match={m} names={names} teams={teams} onMatch={onMatch} />
                ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export const stateLabel = (comp: Pick<Competition, "format" | "matches">) => ({ setup: "준비", groups: comp.format === "league" ? "진행 중" : "조별 리그", knockout: comp.format === "knockout" ? "진행 중" : "본선", done: "끝" })[compState(comp)];
