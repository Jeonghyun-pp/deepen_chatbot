import type { Tool } from "./types"
import { findNodeByLabel, getNeighbors } from "@/app/graph/_data/projection"
import type { GraphNode, GraphEdge } from "@/app/graph/_data/types"
import { callOpenAI } from "@/lib/clients/openai"

interface Args extends Record<string, unknown> {
  centerNodeId?: string
  centerLabel?: string
  /** 1 = 직접 이웃만 (기본), 2 = 이웃의 이웃까지 */
  depth?: 1 | 2
}

const MAX_DEPTH = 2
const MAX_NODES_IN_PROMPT = 25
const MAX_EDGES_IN_PROMPT = 40

const SYSTEM_PROMPT = `당신은 지식 그래프 일부 영역을 짧게 요약하는 작가입니다.
중심 노드와 그 이웃 노드/엣지 정보가 주어집니다. 3~4문장으로 답하세요.

규칙:
- 중심 노드가 무엇이고 어떤 개념·기법인지 한 문장
- 이웃 노드 2~3개를 자연스럽게 인용하며 관계(prerequisite/contains/relatedTo)가 어떻게 이어지는지 설명
- 그래프에 없는 정보는 추측·창작 금지
- 노드 ID는 인용하지 말 것 (라벨만 사용)`

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string", description: "3~4문장 요약" },
  },
  required: ["summary"],
} as const

export const summarizeSubgraphTool: Tool<Args> = {
  name: "summarize_subgraph",
  description:
    "특정 노드 주변(1~2 hop)을 모아 3~4문장으로 자연어 요약을 만든다. 사용자가 그래프 한 부분을 한 줄로 정리해달라거나, 특정 개념의 주변 맥락을 묻거나, '이 영역이 무슨 이야기야' 같은 zoom-out 질문에 적합. centerNodeId 또는 centerLabel 둘 중 하나는 필수.",
  requiresApproval: false,
  parameters: {
    type: "object",
    properties: {
      centerNodeId: {
        type: "string",
        description: "중심 노드의 ID",
      },
      centerLabel: {
        type: "string",
        description: "ID 대신 label로 중심 노드 지정 (fuzzy 매칭)",
      },
      depth: {
        type: "integer",
        enum: [1, 2],
        description: "이웃 탐색 깊이 (기본 1)",
      },
    },
    additionalProperties: false,
  },
  execute: async (args, { graphData }) => {
    // 1) 중심 노드 찾기
    let center: GraphNode | null = null
    if (args.centerNodeId) {
      center =
        graphData.nodes.find((n) => n.id === args.centerNodeId) ?? null
    }
    if (!center && args.centerLabel) {
      center = findNodeByLabel(graphData, args.centerLabel)
    }
    if (!center) {
      return {
        summary: "중심 노드를 찾지 못했습니다 — centerNodeId 또는 centerLabel을 다시 지정해 주세요.",
      }
    }

    // 2) 이웃 수집
    const depth = Math.min(args.depth ?? 1, MAX_DEPTH)
    const collectedNodes = new Map<string, GraphNode>()
    const collectedEdges = new Map<string, GraphEdge>()
    collectedNodes.set(center.id, center)

    let frontier: GraphNode[] = [center]
    for (let d = 0; d < depth; d++) {
      const nextFrontier: GraphNode[] = []
      for (const n of frontier) {
        const { nodes: neigh, edges } = getNeighbors(graphData, n.id)
        for (const e of edges) collectedEdges.set(e.id, e)
        for (const nn of neigh) {
          if (!collectedNodes.has(nn.id)) {
            collectedNodes.set(nn.id, nn)
            nextFrontier.push(nn)
          }
        }
      }
      frontier = nextFrontier
      if (frontier.length === 0) break
    }

    if (collectedEdges.size === 0) {
      return {
        summary: `"${center.label}" 노드는 그래프에 있지만 연결된 이웃이 없어 요약할 맥락이 부족합니다.`,
      }
    }

    // 3) 프롬프트 구성
    const labelById = new Map(
      Array.from(collectedNodes.values()).map((n) => [n.id, n.label])
    )

    const nodesBlock = Array.from(collectedNodes.values())
      .slice(0, MAX_NODES_IN_PROMPT)
      .map(
        (n) =>
          `- [${n.type}] ${n.label}${n.content ? ": " + n.content.slice(0, 120) : ""}`
      )
      .join("\n")

    const edgesBlock = Array.from(collectedEdges.values())
      .slice(0, MAX_EDGES_IN_PROMPT)
      .map((e) => {
        const a = labelById.get(e.source) ?? "?"
        const b = labelById.get(e.target) ?? "?"
        return `- ${a} --[${e.type}]--> ${b}`
      })
      .join("\n")

    const userPrompt = [
      `중심 노드: ${center.label} (type: ${center.type})`,
      `depth: ${depth}`,
      "",
      "노드:",
      nodesBlock,
      "",
      "엣지:",
      edgesBlock,
    ].join("\n")

    // 4) LLM 호출
    try {
      const result = await callOpenAI<{ summary: string }>({
        systemPrompt: SYSTEM_PROMPT,
        userPrompt,
        jsonSchema: {
          name: "subgraph_summary",
          schema: OUTPUT_SCHEMA as unknown as Record<string, unknown>,
        },
        maxTokens: 400,
      })
      return {
        summary: result.data.summary,
        data: {
          centerId: center.id,
          centerLabel: center.label,
          nodeCount: collectedNodes.size,
          edgeCount: collectedEdges.size,
        },
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return {
        summary: `요약 생성 실패: ${msg}`,
      }
    }
  },
}
