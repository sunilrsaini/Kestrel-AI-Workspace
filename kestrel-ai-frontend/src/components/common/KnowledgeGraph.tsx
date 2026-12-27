import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  ArrowRight,
  Database,
  FileText,
  Folder,
  Maximize2,
  MessageSquarePlus,
  Network,
  RefreshCw,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import type {
  DataSourceType,
  KnowledgeGraphData,
  KnowledgeGraphLink,
  KnowledgeGraphNode,
} from '../../shared/types';
import { ErrorState, LoadingSkeleton, formatRelativeTime } from './UIStates';

interface SimNode extends d3.SimulationNodeDatum, KnowledgeGraphNode {}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  id: string;
  kind: KnowledgeGraphLink['kind'];
  strength: number;
  reason: string;
}

function getSourceColor(type: DataSourceType): string {
  switch (type) {
    case 'confluence':
      return '#6366f1'; // indigo
    case 'notion':
      return '#a855f7'; // violet
    case 'gdrive':
      return '#06b6d4'; // cyan
    case 'github':
      return '#3b82f6'; // blue
    case 's3':
      return '#f59e0b'; // amber
    default:
      return '#14b8a6'; // teal
  }
}

export function KnowledgeGraph({
  heightClass = 'h-[540px]',
  onSelectDocument,
  onSelectSource,
  onScopeInChat,
  onAskRelation,
}: {
  heightClass?: string;
  onSelectDocument?: (node: KnowledgeGraphNode) => void;
  onSelectSource?: (sourceId: string) => void;
  onScopeInChat?: (node: KnowledgeGraphNode) => void;
  onAskRelation?: (sourceNode: KnowledgeGraphNode, peerNode: KnowledgeGraphNode, reason: string) => void;
}) {
  const [graph, setGraph] = useState<KnowledgeGraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [crossLinksOnly, setCrossLinksOnly] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<{
    label: string;
    subtitle: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [dimensions, setDimensions] = useState({ width: 760, height: 520 });

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<KnowledgeGraphData>('/api/sources/graph');
      setGraph(data);
      if (!selectedNodeId && data.nodes.length > 0) {
        setSelectedNodeId(data.nodes[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load relationship graph.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 120 && rect.height > 120) {
        setDimensions({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const filteredData = useMemo(() => {
    if (!graph) return { nodes: [] as KnowledgeGraphNode[], links: [] as KnowledgeGraphLink[] };
    const q = search.trim().toLowerCase();

    const matchingIds = new Set<string>();
    for (const n of graph.nodes) {
      if (typeFilter !== 'all' && n.sourceType !== typeFilter) {
        continue;
      }
      if (!q) {
        matchingIds.add(n.id);
      } else {
        const hay = `${n.label} ${n.sourceName} ${n.folderPath || ''} ${n.section || ''} ${n.excerpt || ''}`.toLowerCase();
        if (hay.includes(q)) {
          matchingIds.add(n.id);
          matchingIds.add(n.sourceId);
        }
      }
    }

    const links = graph.links.filter((l) => {
      if (!matchingIds.has(l.source) || !matchingIds.has(l.target)) return false;
      if (crossLinksOnly && l.kind === 'contains') {
        return false;
      }
      return true;
    });

    let nodes = graph.nodes.filter((n) => matchingIds.has(n.id));
    if (crossLinksOnly) {
      const connectedDocIds = new Set<string>();
      links.forEach((l) => {
        connectedDocIds.add(l.source);
        connectedDocIds.add(l.target);
      });
      nodes = nodes.filter((n) => connectedDocIds.has(n.id));
    }

    return { nodes, links };
  }, [graph, search, typeFilter, crossLinksOnly]);

  const selectedNode = useMemo(
    () => graph?.nodes.find((n) => n.id === selectedNodeId) || null,
    [graph, selectedNodeId]
  );

  const selectedConnections = useMemo(() => {
    if (!graph || !selectedNode) return [];
    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    return graph.links
      .filter((l) => l.source === selectedNode.id || l.target === selectedNode.id)
      .map((l) => {
        const peerId = l.source === selectedNode.id ? l.target : l.source;
        const peer = nodeById.get(peerId);
        return peer ? { link: l, peer } : null;
      })
      .filter((item): item is { link: KnowledgeGraphLink; peer: KnowledgeGraphNode } => item !== null)
      .sort((a, b) => (a.link.kind === 'related' ? -1 : 1) - (b.link.kind === 'related' ? -1 : 1));
  }, [graph, selectedNode]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || loading || !graph) return;

    const { width, height } = dimensions;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (filteredData.nodes.length === 0) return;

    const simNodes: SimNode[] = filteredData.nodes.map((n) => ({ ...n }));
    const simLinks: SimLink[] = filteredData.links.map((l) => ({
      id: l.id,
      source: l.source,
      target: l.target,
      kind: l.kind,
      strength: l.strength,
      reason: l.reason,
    }));

    const getEndpointId = (end: string | number | SimNode): string =>
      typeof end === 'object' ? end.id : String(end);

    const neighborMap = new Map<string, Set<string>>();
    for (const l of simLinks) {
      const sId = getEndpointId(l.source);
      const tId = getEndpointId(l.target);
      if (!neighborMap.has(sId)) neighborMap.set(sId, new Set());
      if (!neighborMap.has(tId)) neighborMap.set(tId, new Set());
      neighborMap.get(sId)!.add(tId);
      neighborMap.get(tId)!.add(sId);
    }

    const rootGroup = svg.append('g');

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.45, 2.8])
      .on('zoom', (event) => {
        rootGroup.attr('transform', event.transform.toString());
      });

    zoomBehaviorRef.current = zoom;
    svg.call(zoom);

    const linkGroup = rootGroup
      .append('g')
      .attr('stroke-linecap', 'round')
      .selectAll<SVGLineElement, SimLink>('line')
      .data(simLinks)
      .join('line')
      .attr('stroke', (d) => (d.kind === 'related' ? '#06b6d4' : '#94a3b8'))
      .attr('stroke-opacity', (d) => (d.kind === 'related' ? 0.65 : 0.35))
      .attr('stroke-width', (d) => (d.kind === 'related' ? 1.5 + d.strength * 1.4 : 1.25))
      .attr('stroke-dasharray', (d) => (d.kind === 'related' ? '5 4' : null));

    const nodeGroup = rootGroup
      .append('g')
      .selectAll<SVGGElement, SimNode>('g')
      .data(simNodes)
      .join('g')
      .attr('cursor', 'pointer');

    // Outer ring for selected / source hub nodes
    nodeGroup
      .append('circle')
      .attr('r', (d) => (d.kind === 'source' ? 22 : 12))
      .attr('fill', (d) =>
        d.kind === 'source' ? getSourceColor(d.sourceType) : '#ffffff'
      )
      .attr('fill-opacity', (d) => (d.kind === 'source' ? 0.92 : 0.96))
      .attr('stroke', (d) => {
        if (d.id === selectedNodeId) return '#f43f5e';
        return d.kind === 'source' ? '#ffffff' : getSourceColor(d.sourceType);
      })
      .attr('stroke-width', (d) => (d.id === selectedNodeId ? 3 : d.kind === 'source' ? 2.5 : 2));

    // Inner dot for document nodes
    nodeGroup
      .filter((d) => d.kind === 'document')
      .append('circle')
      .attr('r', 4)
      .attr('fill', (d) => getSourceColor(d.sourceType));

    // Short glyph inside source hubs
    nodeGroup
      .filter((d) => d.kind === 'source')
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('fill', '#ffffff')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .attr('pointer-events', 'none')
      .text((d) => d.sourceType.slice(0, 2).toUpperCase());

    // Node labels
    nodeGroup
      .append('text')
      .attr('x', 0)
      .attr('y', (d) => (d.kind === 'source' ? 34 : 23))
      .attr('text-anchor', 'middle')
      .attr('font-size', (d) => (d.kind === 'source' ? '11px' : '10px'))
      .attr('font-weight', (d) => (d.kind === 'source' ? '600' : '500'))
      .attr('class', 'fill-slate-700 dark:fill-slate-200 select-none pointer-events-none')
      .text((d) =>
        d.label.length > 24 ? `${d.label.slice(0, 22)}…` : d.label
      );

    const simulation = d3
      .forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance((d) => (d.kind === 'contains' ? 78 : 136))
          .strength((d) => (d.kind === 'contains' ? 0.72 : d.strength * 0.38))
      )
      .force(
        'charge',
        d3.forceManyBody<SimNode>().strength((d) => (d.kind === 'source' ? -360 : -160))
      )
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force(
        'collision',
        d3.forceCollide<SimNode>().radius((d) => (d.kind === 'source' ? 38 : 24))
      );

    const dragBehavior = d3
      .drag<SVGGElement, SimNode>()
      .on('start', (event, d) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });

    nodeGroup.call(dragBehavior);

    nodeGroup
      .on('mouseenter', (_event, d) => {
        const neighbors = neighborMap.get(d.id) || new Set<string>();
        nodeGroup.attr('opacity', (n) =>
          n.id === d.id || neighbors.has(n.id) ? 1 : 0.25
        );
        linkGroup.attr('stroke-opacity', (l) => {
          const sId = getEndpointId(l.source);
          const tId = getEndpointId(l.target);
          return sId === d.id || tId === d.id ? 0.95 : 0.1;
        });
        setHoveredInfo({
          label: d.label,
          subtitle:
            d.kind === 'source'
              ? `${d.sourceType.toUpperCase()} · ${d.documentCount ?? 0} indexed docs`
              : `${d.sourceName} · ${d.folderPath || 'root'}`,
        });
      })
      .on('mouseleave', () => {
        nodeGroup.attr('opacity', 1);
        linkGroup.attr('stroke-opacity', (l) => (l.kind === 'related' ? 0.65 : 0.35));
        setHoveredInfo(null);
      })
      .on('click', (_event, d) => {
        setSelectedNodeId(d.id);
      });

    simulation.on('tick', () => {
      linkGroup
        .attr('x1', (d) => (typeof d.source === 'object' ? d.source.x ?? 0 : 0))
        .attr('y1', (d) => (typeof d.source === 'object' ? d.source.y ?? 0 : 0))
        .attr('x2', (d) => (typeof d.target === 'object' ? d.target.x ?? 0 : 0))
        .attr('y2', (d) => (typeof d.target === 'object' ? d.target.y ?? 0 : 0));

      nodeGroup.attr('transform', (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
    });

    return () => {
      simulation.stop();
    };
  }, [filteredData, dimensions, loading, graph, selectedNodeId]);

  const handleZoomBy = (factor: number) => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(200)
      .call(zoomBehaviorRef.current.scaleBy, factor);
  };

  const handleResetZoom = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(260)
      .call(zoomBehaviorRef.current.transform, d3.zoomIdentity);
  };

  if (loading) {
    return <LoadingSkeleton rows={6} />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadGraph} />;
  }

  const relatedEdgeCount =
    filteredData.links.filter((l) => l.kind === 'related').length;

  return (
    <div className="space-y-3">
      {/* Graph Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Highlight nodes by topic, folder, or source…"
            aria-label="Filter relationship graph"
            className="w-full rounded-xl border border-white/75 bg-white/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 backdrop-blur-md focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter graph by connector type"
            className="rounded-xl border border-white/75 bg-white/65 px-2.5 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200"
          >
            <option value="all">All types</option>
            <option value="confluence">Confluence</option>
            <option value="notion">Notion</option>
            <option value="gdrive">Google Drive</option>
            <option value="github">GitHub</option>
            <option value="s3">S3 Bucket</option>
          </select>

          <button
            type="button"
            onClick={() => setCrossLinksOnly((v) => !v)}
            aria-pressed={crossLinksOnly}
            className={`whitespace-nowrap rounded-xl border px-3 py-1.5 font-medium transition-colors ${
              crossLinksOnly
                ? 'border-cyan-500 bg-cyan-500/15 text-cyan-800 dark:border-cyan-400/50 dark:text-cyan-300'
                : 'border-white/75 bg-white/65 text-slate-700 hover:bg-white dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200'
            }`}
          >
            Cross-document links only ({relatedEdgeCount})
          </button>

          <div className="inline-flex items-center rounded-xl border border-white/75 bg-white/65 p-0.5 dark:border-white/10 dark:bg-white/[0.05]">
            <button
              type="button"
              onClick={() => handleZoomBy(1.22)}
              aria-label="Zoom in graph"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomBy(0.82)}
              aria-label="Zoom out graph"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetZoom}
              aria-label="Reset graph zoom"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={loadGraph}
            aria-label="Refresh graph"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-white/75 bg-white/65 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-white dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Main Canvas + Selected Node Inspector */}
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div
          ref={containerRef}
          className={`relative ${heightClass} overflow-hidden rounded-2xl border border-white/80 bg-white/62 shadow-[0_8px_32px_-10px_rgba(79,70,229,0.14)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#0B1022]/75`}
        >
          <svg
            ref={svgRef}
            width={dimensions.width}
            height={dimensions.height}
            role="img"
            aria-label="D3 force-directed relationship graph of Kestrel data sources and indexed documents"
            className="h-full w-full touch-none"
          />

          {filteredData.nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No interconnected nodes match your current filter.
            </div>
          )}

          {/* Hover Tooltip Pill */}
          {hoveredInfo && (
            <div className="pointer-events-none absolute left-3 top-3 max-w-xs rounded-xl border border-white/85 bg-white/92 px-3 py-2 text-xs shadow-lg backdrop-blur-xl dark:border-white/15 dark:bg-[#0F162D]/95">
              <div className="truncate font-semibold text-slate-900 dark:text-white">
                {hoveredInfo.label}
              </div>
              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {hoveredInfo.subtitle}
              </div>
            </div>
          )}

          {/* Bottom-left Legend */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-xl border border-white/80 bg-white/85 px-3 py-1.5 text-[11px] text-slate-600 backdrop-blur-xl dark:border-white/10 dark:bg-[#0F162D]/85 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
              Source hub
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-cyan-500 bg-white dark:bg-slate-900" />
              Document
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-slate-400" />
              Contains
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-cyan-500" />
              Related topic
            </span>
          </div>
        </div>

        {/* Selected Node Details & Interconnections */}
        <aside className="flex max-h-[540px] flex-col rounded-2xl border border-white/80 bg-white/70 p-4 text-xs backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/70">
          {selectedNode ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-slate-200/70 pb-3 dark:border-white/[0.08]">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-cyan-400">
                    {selectedNode.kind === 'source' ? (
                      <Database className="h-3.5 w-3.5" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                    <span>{selectedNode.kind === 'source' ? 'Data Source' : 'Document'}</span>
                  </div>
                  <h3 className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-white">
                    {selectedNode.label}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedNode.sourceName}
                    {selectedNode.updatedAt ? ` · ${formatRelativeTime(selectedNode.updatedAt)}` : ''}
                  </p>
                </div>
              </div>

              <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                {selectedNode.folderPath && (
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
                    <span className="truncate">
                      {selectedNode.folderPath}/{selectedNode.fileName || selectedNode.label}
                    </span>
                  </div>
                )}

                {selectedNode.excerpt && (
                  <p className="rounded-xl border border-slate-200/80 bg-white/75 p-2.5 leading-relaxed text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300">
                    {selectedNode.excerpt}
                  </p>
                )}

                <div>
                  <h4 className="mb-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Interconnected nodes ({selectedConnections.length})
                  </h4>
                  {selectedConnections.length === 0 ? (
                    <p className="text-[11px] text-slate-500">No linked nodes in current view.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {selectedConnections.map(({ link, peer }) => (
                        <li
                          key={link.id}
                          className="rounded-xl border border-slate-200/80 bg-white/70 p-2 text-left transition-colors hover:border-indigo-400 hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.04] dark:hover:border-cyan-400/50"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedNodeId(peer.id)}
                            className="w-full text-left"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                {peer.label}
                              </span>
                              <span
                                className={`shrink-0 font-mono text-[10px] ${
                                  link.kind === 'related'
                                    ? 'text-cyan-600 dark:text-cyan-400'
                                    : 'text-slate-400'
                                }`}
                              >
                                {link.kind === 'related' ? 'Related' : 'Source'}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {link.reason}
                            </p>
                          </button>
                          {onAskRelation && link.kind === 'related' && (
                            <button
                              type="button"
                              onClick={() => onAskRelation(selectedNode, peer, link.reason)}
                              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                            >
                              <Sparkles className="h-3 w-3" />
                              Ask how these connect
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {(onSelectDocument || onSelectSource || onScopeInChat) && (
                <div className="mt-3 space-y-2 border-t border-slate-200/70 pt-3 dark:border-white/[0.08]">
                  {onScopeInChat && (
                    <button
                      type="button"
                      onClick={() => onScopeInChat(selectedNode)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-3 py-2 text-xs font-semibold text-white transition-all hover:brightness-110"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      <span>
                        {selectedNode.kind === 'document'
                          ? 'Scope chat to this file'
                          : 'Activate source in chat'}
                      </span>
                    </button>
                  )}
                  {(onSelectDocument || onSelectSource) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedNode.kind === 'document' && onSelectDocument) {
                          onSelectDocument(selectedNode);
                        } else if (onSelectSource) {
                          onSelectSource(selectedNode.sourceId);
                        }
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
                    >
                      <span>
                        {selectedNode.kind === 'document'
                          ? 'Open file in Source Drawer'
                          : 'Browse files in source'}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400">
              <Network className="mb-2 h-6 w-6 text-indigo-500 dark:text-cyan-400" />
              <p>Click any source or document node to inspect relationships.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export function KnowledgeGraphModal({
  open,
  onClose,
  onSelectDocument,
  onSelectSource,
  onScopeInChat,
  onAskRelation,
}: {
  open: boolean;
  onClose: () => void;
  onSelectDocument?: (node: KnowledgeGraphNode) => void;
  onSelectSource?: (sourceId: string) => void;
  onScopeInChat?: (node: KnowledgeGraphNode) => void;
  onAskRelation?: (sourceNode: KnowledgeGraphNode, peerNode: KnowledgeGraphNode, reason: string) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="knowledge-graph-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/80 bg-white/92 shadow-2xl backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#0D1326]/95">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-6 py-4 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-xs">
              <Network className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="knowledge-graph-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Workspace Knowledge Graph
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Explore how indexed files and data sources connect across shared concepts.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close knowledge graph"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <KnowledgeGraph
            heightClass="h-[520px]"
            onSelectDocument={(node) => {
              onClose();
              onSelectDocument?.(node);
            }}
            onSelectSource={(sourceId) => {
              onClose();
              onSelectSource?.(sourceId);
            }}
            onScopeInChat={(node) => {
              onClose();
              onScopeInChat?.(node);
            }}
            onAskRelation={(srcNode, peerNode, reason) => {
              onClose();
              onAskRelation?.(srcNode, peerNode, reason);
            }}
          />
        </div>
      </div>
    </div>
  );
}
