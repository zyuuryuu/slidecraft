/** 数字を持つ図の種類ごとの最小の原文と、数字を持たない種類（#1068）。どちらにも無い種類は form-chart-grid-1068 が落とす。 */
export const DIAGRAM_TYPES_WITHOUT_NUMBERS = ["flowchart", "network", "orgchart", "sequence", "timeline", "journey"];
export const DIAGRAM_TYPES_WITH_NUMBERS: Record<string, string> = {
  xychart: "type: xychart\nnodes: []\nxychart:\n  categories: [a]\n  series:\n    - { kind: bar, values: [1] }",
  radar: "type: radar\nnodes: []\nradar:\n  axes: [a, b, c]\n  series:\n    - { values: [1, 2, 3] }",
  scatter: "type: scatter\nnodes: []\nscatter:\n  series:\n    - points:\n        - { label: a, x: 1, y: 2 }",
  quadrant: "type: quadrant\nnodes: []\nquadrant:\n  points:\n    - { label: a, x: 0.1, y: 0.2 }",
  kpi: "type: kpi\nnodes: []\nkpi:\n  cards:\n    - { value: 120億, label: 売上 }",
  gantt: "type: gantt\nnodes: []\ngantt:\n  tasks:\n    - { name: 設計, start: 0, end: 5 }",
  pie: "type: pie\nnodes:\n  - { id: a, label: 自社, value: 60 }",
};
