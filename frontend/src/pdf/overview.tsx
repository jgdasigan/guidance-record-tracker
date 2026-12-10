import { Circle, Document, Page, Path, pdf, StyleSheet, Svg, Text, View } from '@react-pdf/renderer'
import { formatTimestamp } from '../lib/format.ts'
import { formatPercent, type Share } from '../lib/overview.ts'

const NAVY = '#1b3f73'
const INK = '#243044'
const MUTED = '#667588'
const LINE = '#d5dee8'
const PANEL = '#f4f7fa'
const BAR_COLORS = ['#3d7ec8', '#e08a3c', '#7b6fe0', '#2f9e8f', '#d4533b', '#2f8f55', '#d4a017', '#5d7c99']

const STATUS_COLORS: Record<string, string> = {
  under_assessment: '#e0a106',
  for_counseling: '#d4533b',
  cleared: '#1f6b45',
  for_recommendation: '#3b6fd8',
}

const STATUS_SHORT: Record<string, string> = {
  under_assessment: 'Assessment',
  for_counseling: 'Counseling',
  cleared: 'Cleared',
  for_recommendation: 'Recommendation',
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 28,
    paddingBottom: 28,
    paddingHorizontal: 28,
    fontFamily: 'Helvetica',
    fontSize: 9,
    color: INK,
    backgroundColor: '#ffffff',
  },
  title: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 20,
    textAlign: 'center',
    color: NAVY,
  },
  subtitle: {
    marginTop: 3,
    textAlign: 'center',
    color: MUTED,
    fontSize: 9,
  },
  prepared: {
    marginTop: 2,
    textAlign: 'center',
    color: MUTED,
    fontSize: 8,
  },
  filters: {
    marginTop: 10,
    backgroundColor: '#e7eef6',
    borderRadius: 2,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  filterText: {
    textAlign: 'center',
    color: '#3e5672',
    fontSize: 8,
  },
  filterTextSecondary: {
    marginTop: 3,
    textAlign: 'center',
    color: '#3e5672',
    fontSize: 8,
  },
  metrics: {
    marginTop: 8,
    flexDirection: 'row',
    gap: 6,
  },
  metric: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: PANEL,
    borderWidth: 1,
    borderColor: '#e3e8ee',
    paddingVertical: 8,
    paddingHorizontal: 3,
  },
  metricValue: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 16,
    color: INK,
  },
  metricLabel: {
    marginTop: 2,
    fontSize: 6.5,
    letterSpacing: 0.4,
    color: MUTED,
    textAlign: 'center',
  },
  split: {
    marginTop: 8,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'stretch',
  },
  column: { flex: 1, flexDirection: 'column' },
  panel: {
    borderWidth: 1,
    borderColor: LINE,
    overflow: 'hidden',
  },
  panelHead: {
    backgroundColor: NAVY,
    color: '#ffffff',
    fontFamily: 'Helvetica-Bold',
    fontSize: 9,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  panelBody: {
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  donutRow: { flexDirection: 'row', alignItems: 'center' },
  donutWrap: { width: 108, height: 108, position: 'relative' },
  donutCenter: {
    position: 'absolute',
    top: 34,
    left: 24,
    width: 60,
    alignItems: 'center',
  },
  donutValue: { fontFamily: 'Helvetica-Bold', fontSize: 9, color: INK },
  donutCaption: { fontSize: 6, color: MUTED, textAlign: 'center' },
  legend: { flex: 1, marginLeft: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', marginBottom: 3 },
  swatch: { width: 8, height: 8, marginRight: 4 },
  legendLabel: { flex: 1, fontSize: 7.5, color: INK },
  legendValue: { width: 34, textAlign: 'right', fontSize: 7.5, color: INK },
  empty: { color: MUTED, fontSize: 8 },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  barLabel: { width: 92, fontSize: 7.5, color: INK, paddingRight: 4 },
  barTrack: {
    flex: 1,
    flexDirection: 'row',
    height: 7,
    backgroundColor: '#e6edf4',
    borderRadius: 2,
    overflow: 'hidden',
  },
  barFill: { height: 7 },
  barValue: { width: 28, textAlign: 'right', fontSize: 8, color: INK },
  snapshot: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    height: 108,
    paddingTop: 4,
  },
  snapshotCol: { alignItems: 'center', width: 70 },
  snapshotCount: { fontSize: 8, marginBottom: 2, color: INK },
  snapshotLabel: { marginTop: 3, fontSize: 6.5, textAlign: 'center', color: MUTED },
  tableWrap: { marginTop: 8 },
  tableHead: {
    flexDirection: 'row',
    backgroundColor: NAVY,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderLeftColor: LINE,
    borderRightColor: LINE,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  tableRowAlt: { backgroundColor: '#f7f9fb' },
  headCell: { color: '#ffffff', fontFamily: 'Helvetica-Bold', fontSize: 8 },
  cell: { fontSize: 8, color: INK },
  nameCol: { flex: 1 },
  numCol: { width: 70, textAlign: 'right' },
})

export interface OverviewReport {
  schoolName: string
  officeName: string
  preparedBy: string
  issuedAt: Date
  year: string
  grade: string
  sex: string
  section: string
  status: string
  caseViolations: string
  studentCount: number
  withCase: number
  withSanction: number
  statuses: Share[]
  grades: Share[]
  sections: Share[]
  violations: Share[]
}

export function renderOverviewReport(data: OverviewReport): Promise<Blob> {
  return pdf(<OverviewDocument data={data} />).toBlob()
}

function OverviewDocument({ data }: { data: OverviewReport }) {
  const cleared = data.statuses.find((row) => row.key === 'cleared')
  const counseling = data.statuses.find((row) => row.key === 'for_counseling')
  const distribution = data.sections.length > 0 ? data.sections : data.grades
  const distributionTitle = data.sections.length > 0 ? `Sections in ${data.grade}` : 'Students by Grade'
  const metrics = [
    { label: 'STUDENTS', value: String(data.studentCount) },
    { label: 'WITH A CASE', value: String(data.withCase) },
    { label: 'WITH A SANCTION', value: String(data.withSanction) },
    { label: 'CLEARED', value: formatPercent(cleared?.percent ?? 0) },
    { label: 'FOR COUNSELING', value: formatPercent(counseling?.percent ?? 0) },
  ]
  const violationBlock = Math.max(DONUT_SIZE, Math.max(data.violations.length, 1) * LEGEND_ROW)
  const rowOne = PANEL_FRAME + Math.max(barBlock(data.statuses.length), violationBlock)
  const rowTwo = PANEL_FRAME + Math.max(barBlock(distribution.length), SNAPSHOT_BLOCK)

  return (
    <Document title="Guidance Case Overview">
      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>Guidance Case Overview</Text>
        <Text style={styles.prepared}>
          {data.schoolName} · {data.officeName} · Prepared {formatTimestamp(data.issuedAt.toISOString())} by {data.preparedBy}
        </Text>
        <View style={styles.filters}>
          <Text style={styles.filterText}>
            {`Academic year: ${data.year}  |  Grade: ${data.grade}  |  Section: ${data.section}  |  Gender: ${data.sex}  |  Status: ${data.status}`}
          </Text>
          <Text style={styles.filterTextSecondary}>
            {`Case violations: ${data.caseViolations}`}
          </Text>
        </View>
        <View style={styles.metrics}>
          {metrics.map((metric) => (
            <View key={metric.label} style={styles.metric}>
              <Text style={styles.metricValue}>{metric.value}</Text>
              <Text style={styles.metricLabel}>{metric.label}</Text>
            </View>
          ))}
        </View>
        <View style={styles.split}>
          <View style={styles.column}>
            <BarPanel title="Status by Student" rows={data.statuses} colorFor={statusColor} height={rowOne} />
          </View>
          <View style={styles.column}>
            <ViolationPanel rows={data.violations} height={rowOne} />
          </View>
        </View>
        <View style={styles.split}>
          <View style={styles.column}>
            <BarPanel title={distributionTitle} rows={distribution} height={rowTwo} />
          </View>
          <View style={styles.column}>
            <View style={[styles.panel, { height: rowTwo }]}>
              <Text style={styles.panelHead}>Status Snapshot</Text>
              <View style={styles.panelBody}>
                <StatusSnapshot rows={data.statuses} />
              </View>
            </View>
          </View>
        </View>
        <ViolationTable rows={data.violations} />
      </Page>
    </Document>
  )
}

const PANEL_FRAME = 34
const BAR_ROW_HEIGHT = 15
const SNAPSHOT_BLOCK = 116
const DONUT_SIZE = 108
const LEGEND_ROW = 12

function barBlock(count: number): number {
  return Math.max(count, 1) * BAR_ROW_HEIGHT
}

function BarPanel({
  title,
  rows,
  colorFor,
  height,
}: {
  title: string
  rows: Share[]
  colorFor?: (row: Share, index: number) => string
  height: number
}) {
  const peak = Math.max(...rows.map((row) => row.count), 1)
  return (
    <View style={[styles.panel, { height }]}>
      <Text style={styles.panelHead}>{title}</Text>
      <View style={styles.panelBody}>
        {rows.length === 0 ? <Text style={styles.empty}>None in this view.</Text> : rows.map((row, index) => (
          <View key={row.key} style={styles.barRow}>
            <Text style={styles.barLabel}>{row.label}</Text>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.barFill,
                  {
                    flex: row.count,
                    backgroundColor: colorFor?.(row, index) ?? BAR_COLORS[index % BAR_COLORS.length],
                  },
                ]}
              />
              <View style={{ flex: Math.max(peak - row.count, 0) }} />
            </View>
            <Text style={styles.barValue}>{row.count}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

function ViolationPanel({ rows, height }: { rows: Share[]; height: number }) {
  return (
    <View style={[styles.panel, { height }]}>
      <Text style={styles.panelHead}>Case Violations</Text>
      <View style={styles.panelBody}>
        {rows.length === 0 ? <Text style={styles.empty}>None in this view.</Text> : (
          <View style={styles.donutRow}>
            <Donut rows={rows} />
            <View style={styles.legend}>
              {rows.map((row, index) => (
                <View key={row.key} style={styles.legendItem}>
                  <View style={[styles.swatch, { backgroundColor: BAR_COLORS[index % BAR_COLORS.length] }]} />
                  <Text style={styles.legendLabel}>{row.label}</Text>
                  <Text style={styles.legendValue}>{row.count}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    </View>
  )
}

function Donut({ rows }: { rows: Share[] }) {
  const size = DONUT_SIZE
  const center = size / 2
  const radius = 36
  const stroke = 14
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  const largest = rows.reduce((best, row) => (row.count > best.count ? row : best), rows[0])
  const slices = donutSlices(rows, total)

  return (
    <View style={styles.donutWrap}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={center} cy={center} r={radius} stroke="#e6edf4" strokeWidth={stroke} fill="none" />
        {slices.map((slice) => (
          slice.full
            ? (
              <Circle
                key={slice.key}
                cx={center}
                cy={center}
                r={radius}
                stroke={slice.color}
                strokeWidth={stroke}
                fill="none"
              />
            )
            : (
              <Path
                key={slice.key}
                d={arcPath(center, center, radius, slice.start, slice.end)}
                stroke={slice.color}
                strokeWidth={stroke}
                fill="none"
              />
            )
        ))}
      </Svg>
      <View style={styles.donutCenter}>
        <Text style={styles.donutValue}>{formatPercent(largest?.percent ?? 0)}</Text>
        <Text style={styles.donutCaption}>{(largest?.label ?? 'None').split(' ').slice(0, 2).join(' ')}</Text>
      </View>
    </View>
  )
}

function StatusSnapshot({ rows }: { rows: Share[] }) {
  const peak = Math.max(...rows.map((row) => row.count), 1)
  if (rows.length === 0) return <Text style={styles.empty}>None in this view.</Text>
  return (
    <View style={styles.snapshot}>
      {rows.map((row) => (
        <View key={row.key} style={styles.snapshotCol}>
          <Text style={styles.snapshotCount}>{row.count}</Text>
          <View
            style={{
              width: 22,
              height: Math.max(row.count === 0 ? 2 : 8, (row.count / peak) * 72),
              backgroundColor: statusColor(row),
            }}
          />
          <Text style={styles.snapshotLabel}>{STATUS_SHORT[row.key] ?? row.label}</Text>
        </View>
      ))}
    </View>
  )
}

function ViolationTable({ rows }: { rows: Share[] }) {
  return (
    <View style={styles.tableWrap}>
      <View style={styles.tableHead}>
        <Text style={[styles.headCell, styles.nameCol]}>Violation</Text>
        <Text style={[styles.headCell, styles.numCol]}>Count</Text>
        <Text style={[styles.headCell, styles.numCol]}>Share</Text>
      </View>
      {rows.length === 0 ? (
        <View style={styles.tableRow}>
          <Text style={[styles.cell, styles.nameCol]}>None in this view.</Text>
        </View>
      ) : rows.map((row, index) => (
        <View key={row.key} style={[styles.tableRow, index % 2 === 1 ? styles.tableRowAlt : {}]}>
          <Text style={[styles.cell, styles.nameCol]}>{row.label}</Text>
          <Text style={[styles.cell, styles.numCol]}>{row.count}</Text>
          <Text style={[styles.cell, styles.numCol]}>{formatPercent(row.percent)}</Text>
        </View>
      ))}
    </View>
  )
}

function statusColor(row: Share): string {
  return STATUS_COLORS[row.key] ?? NAVY
}

function donutSlices(rows: Share[], total: number): Array<{
  key: string
  color: string
  start: number
  end: number
  full: boolean
}> {
  if (total === 0) return []
  let cursor = 0
  const counted = rows.filter((row) => row.count > 0)
  const gap = counted.length > 1 ? 1.4 : 0
  return counted.map((row, index) => {
    const sweep = (row.count / total) * 360
    const start = cursor
    cursor += sweep
    return {
      key: row.key,
      color: BAR_COLORS[index % BAR_COLORS.length],
      start: start + gap / 2,
      end: cursor - gap / 2,
      full: sweep >= 359,
    }
  }).filter((slice) => slice.full || slice.end - slice.start > 0.4)
}

function arcPath(cx: number, cy: number, radius: number, start: number, end: number): string {
  const from = polar(cx, cy, radius, start)
  const to = polar(cx, cy, radius, end)
  const large = end - start > 180 ? 1 : 0
  return `M ${from.x.toFixed(2)} ${from.y.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${to.x.toFixed(2)} ${to.y.toFixed(2)}`
}

function polar(cx: number, cy: number, radius: number, degrees: number): { x: number; y: number } {
  const radians = ((degrees - 90) * Math.PI) / 180
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  }
}
