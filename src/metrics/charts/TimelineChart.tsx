import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TimeSeriesDataPoint } from '@/store/metricsStore';

export interface Series {
  key: keyof TimeSeriesDataPoint;
  name: string;
  color: string;
}

interface TimelineChartProps {
  title: string;
  unit: string;
  data: TimeSeriesDataPoint[];
  series: Series[];
}

/** Numbers over the simulated time of a run. */
export function TimelineChart({ title, unit, data, series }: TimelineChartProps) {
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        {series.length > 1 && (
          <ul className="flex gap-4 text-xs text-muted-foreground">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 rounded-full" style={{ background: s.color }} />
                {s.name}
              </li>
            ))}
          </ul>
        )}
      </figcaption>
      <div className="h-56 text-xs">
        {data.length < 2 ? (
          <div className="flex h-full items-center justify-center rounded-lg bg-[var(--bench)] text-muted-foreground">
            The line starts after two seconds of simulated time
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="time" tickFormatter={(t) => `${t} s`} stroke="var(--muted-foreground)" tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis width={62} tickFormatter={(v) => `${Number(v).toLocaleString()} ${unit}`} stroke="var(--muted-foreground)" tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                labelFormatter={(t) => `After ${t} s`}
                formatter={(value, name) => [`${Number(value).toLocaleString()} ${unit}`, name]}
              />
              {series.map((s) => (
                <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} isAnimationActive={false} type="monotone" />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </figure>
  );
}
