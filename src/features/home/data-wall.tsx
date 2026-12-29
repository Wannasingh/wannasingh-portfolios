"use client";

import { useEffect, useRef, useState } from "react";
import type { IconType } from "react-icons";
import {
  SiApachecassandra,
  SiApachekafka,
  SiClickhouse,
  SiCockroachlabs,
  SiDuckdb,
  SiElasticsearch,
  SiInfluxdb,
  SiMariadb,
  SiMongodb,
  SiMysql,
  SiOracle,
  SiPostgresql,
  SiRabbitmq,
  SiRedis,
  SiSqlite,
  SiTimescale,
} from "react-icons/si";

interface Engine {
  name: string;
  kind: string;
  icon: IconType;
  /** Brand colour, shown only on hover. */
  color: string;
}

// Edit this list to change the wall. Two rows scroll in opposite directions.
const ROW_A: Engine[] = [
  { name: "MariaDB", kind: "relational · galera", icon: SiMariadb, color: "#c0765a" },
  { name: "Oracle", kind: "relational · pl/sql", icon: SiOracle, color: "#f80000" },
  { name: "PostgreSQL", kind: "relational", icon: SiPostgresql, color: "#4169e1" },
  { name: "MySQL", kind: "relational", icon: SiMysql, color: "#4479a1" },
  { name: "SQLite", kind: "embedded", icon: SiSqlite, color: "#44a8e0" },
  { name: "CockroachDB", kind: "distributed sql", icon: SiCockroachlabs, color: "#6933ff" },
  { name: "DuckDB", kind: "analytics", icon: SiDuckdb, color: "#fff000" },
  { name: "ClickHouse", kind: "columnar", icon: SiClickhouse, color: "#faff69" },
];

const ROW_B: Engine[] = [
  { name: "Redis", kind: "cache", icon: SiRedis, color: "#ff4438" },
  { name: "RabbitMQ", kind: "queue", icon: SiRabbitmq, color: "#ff6600" },
  { name: "Kafka", kind: "log", icon: SiApachekafka, color: "#ffffff" },
  { name: "MongoDB", kind: "document", icon: SiMongodb, color: "#47a248" },
  { name: "Elasticsearch", kind: "search", icon: SiElasticsearch, color: "#00bfb3" },
  { name: "Cassandra", kind: "wide column", icon: SiApachecassandra, color: "#1287b1" },
  { name: "InfluxDB", kind: "time series", icon: SiInfluxdb, color: "#22adf6" },
  { name: "TimescaleDB", kind: "time series", icon: SiTimescale, color: "#fdb515" },
];

const QUERY = "SELECT name FROM engines ORDER BY uptime DESC;";

function EngineChip({ engine }: Readonly<{ engine: Engine }>) {
  const Icon = engine.icon;
  return (
    <li
      className="group flex shrink-0 items-center gap-2.5 rounded-md border border-border/70 px-3.5 py-2.5 transition-colors hover:border-border hover:bg-card"
      style={{ ["--brand" as string]: engine.color }}
    >
      <Icon className="h-5 w-5 text-muted-foreground transition-colors duration-200 group-hover:text-[var(--brand)]" />
      <span className="flex flex-col leading-tight">
        <span className="text-[13px] text-foreground/80 group-hover:text-foreground">{engine.name}</span>
        <span className="font-mono text-[10px] text-muted-foreground/70">{engine.kind}</span>
      </span>
    </li>
  );
}

function MarqueeRow({ engines, reverse, seconds }: Readonly<{ engines: Engine[]; reverse?: boolean; seconds: number }>) {
  // The list is rendered twice so translateX(-50%) loops without a seam.
  const doubled = [...engines, ...engines];
  return (
    <div className="marquee-track mask-fade-x overflow-hidden">
      <ul
        className={`animate-marquee flex w-max gap-3 ${reverse ? "marquee-reverse" : ""}`}
        style={{ ["--marquee-duration" as string]: `${seconds}s` }}
        aria-hidden={false}
      >
        {doubled.map((engine, i) => (
          <EngineChip key={`${engine.name}-${i}`} engine={engine} />
        ))}
      </ul>
    </div>
  );
}

/** Types the query once the wall scrolls into view, then prints a MySQL-style result line. */
function useTypedQuery(target: React.RefObject<HTMLElement | null>): { typed: string; done: boolean } {
  const [typed, setTyped] = useState("");
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTyped(QUERY);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setStarted(true);
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [target]);

  useEffect(() => {
    if (!started) return;
    let i = 0;
    const timer = setInterval(() => {
      i += 1;
      setTyped(QUERY.slice(0, i));
      if (i >= QUERY.length) clearInterval(timer);
    }, 38);
    return () => clearInterval(timer);
  }, [started]);

  return { typed, done: typed.length === QUERY.length };
}

export function DataWall() {
  const ref = useRef<HTMLDivElement>(null);
  const { typed, done } = useTypedQuery(ref);
  const total = ROW_A.length + ROW_B.length;

  return (
    <div ref={ref} className="space-y-5">
      <div className="font-mono text-[12px] leading-relaxed">
        <p className="text-muted-foreground">
          <span className="text-live">mariadb</span>
          <span className="text-muted-foreground/60">@galera</span>
          <span>{"> "}</span>
          <span className="text-foreground">{typed}</span>
          {!done && <span className="cursor-blink text-foreground">▍</span>}
        </p>
        <p className={`text-muted-foreground/70 transition-opacity duration-500 ${done ? "opacity-100" : "opacity-0"}`}>
          {total} rows in set (0.00 sec)
        </p>
      </div>

      {/* The wall escapes the reading column a little, like a gallery strip. */}
      <div className="-mx-6 space-y-3 sm:-mx-24">
        <MarqueeRow engines={ROW_A} seconds={45} />
        <MarqueeRow engines={ROW_B} seconds={50} reverse />
      </div>
    </div>
  );
}
