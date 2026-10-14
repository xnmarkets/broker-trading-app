"use client";

import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, Columns3, Download, Loader2, Rows3, Rows4, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { SavedViews } from "./saved-views";

export type Paging = {
  status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  loadMore: (n: number) => void;
};

function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setV(JSON.parse(raw) as T);
    } catch {
      // Storage unavailable: keep defaults.
    }
  }, [key]);
  return [
    v,
    (next: T) => {
      setV(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // ignore
      }
    },
  ];
}

export interface DataTableProps<T> {
  /** Stable id: column visibility, density and saved views are remembered per table. */
  id: string;
  columns: ColumnDef<T, unknown>[];
  data: T[] | undefined;
  paging?: Paging;
  getRowId: (row: T) => string;
  rowHref?: (row: T) => string;
  /** For rows that open a sheet instead of a page. */
  onRowClick?: (row: T) => void;
  search?: { value: string; onChange: (v: string) => void; placeholder: string };
  filters?: ReactNode;
  /** Shown above the table when rows are selected. */
  bulkActions?: (rows: T[], clear: () => void) => ReactNode;
  /** Download the loaded rows as CSV (hide the button when the role can't export). */
  onExport?: (rows: T[]) => void;
  exportLabel?: string;
  empty?: { title: string; body?: ReactNode; icon?: Parameters<typeof EmptyState>[0]["icon"] };
  /** True when the URL has filters (changes the empty-state copy). */
  filtered?: boolean;
  onClearFilters?: () => void;
  initialHidden?: string[];
  pageSizes?: number[];
  className?: string;
  toolbarExtra?: ReactNode;
  savedViews?: boolean;
}

export function DataTable<T>({
  id,
  columns,
  data,
  paging,
  getRowId,
  rowHref,
  onRowClick,
  search,
  filters,
  bulkActions,
  onExport,
  exportLabel = "Export CSV",
  empty,
  filtered,
  onClearFilters,
  initialHidden = [],
  pageSizes = [25, 50, 100],
  className,
  toolbarExtra,
  savedViews = true,
}: DataTableProps<T>) {
  const router = useRouter();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [visibility, setVisibility] = useStored<VisibilityState>(`pt:cols:${id}`, Object.fromEntries(initialHidden.map((c) => [c, false])));
  const [density, setDensity] = useStored<"comfortable" | "compact">(`pt:density:${id}`, "comfortable");
  const [pageSize, setPageSize] = useStored<number>(`pt:size:${id}`, pageSizes[0]!);
  const [page, setPage] = useState(0);
  const rows = useMemo(() => data ?? [], [data]);

  // A new filter resets to the first page.
  useEffect(() => setPage(0), [search?.value, filtered]);

  const withSelect = useMemo<ColumnDef<T, unknown>[]>(
    () =>
      bulkActions
        ? [
            {
              id: "select",
              enableHiding: false,
              enableSorting: false,
              size: 32,
              header: ({ table }) => (
                <Checkbox
                  aria-label="Select all on this page"
                  checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && "indeterminate")}
                  onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
                  onClick={(e) => e.stopPropagation()}
                />
              ),
              cell: ({ row }) => (
                <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} onClick={(e) => e.stopPropagation()} />
              ),
            },
            ...columns,
          ]
        : columns,
    [bulkActions, columns],
  );

  const table = useReactTable({
    data: rows,
    columns: withSelect,
    getRowId,
    state: { sorting, rowSelection: selection, columnVisibility: visibility, pagination: { pageIndex: page, pageSize } },
    onSortingChange: setSorting,
    onRowSelectionChange: setSelection,
    onColumnVisibilityChange: (u) => setVisibility(typeof u === "function" ? u(visibility) : u),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    manualPagination: true,
    enableRowSelection: !!bulkActions,
  });

  const sorted = table.getRowModel().rows;
  const pageRows = sorted.slice(page * pageSize, (page + 1) * pageSize);
  const loading = data === undefined || paging?.status === "LoadingFirstPage";
  const canMore = paging?.status === "CanLoadMore";
  const hasNext = (page + 1) * pageSize < sorted.length || canMore;
  const selected = table.getSelectedRowModel().rows.map((r) => r.original);
  const dense = density === "compact";

  const next = () => {
    if ((page + 2) * pageSize > sorted.length && canMore) paging?.loadMore(pageSize * 2);
    setPage(page + 1);
  };

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {search && (
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              data-page-search
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
              placeholder={search.placeholder}
              className="h-9 pl-8"
              aria-label={search.placeholder}
            />
            {search.value && (
              <button type="button" className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground" onClick={() => search.onChange("")} aria-label="Clear search">
                <X className="size-4" />
              </button>
            )}
          </div>
        )}
        {filters}
        {filtered && onClearFilters && (
          <Button variant="ghost" size="sm" onClick={onClearFilters} className="text-muted-foreground">
            <X /> Clear
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {toolbarExtra}
          {savedViews && <SavedViews tableId={id} />}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-9">
                <Columns3 /> <span className="hidden lg:inline">Columns</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {table
                .getAllColumns()
                .filter((c) => c.getCanHide())
                .map((c) => (
                  <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()}>
                    {typeof c.columnDef.header === "string" ? c.columnDef.header : c.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="icon" className="size-9" onClick={() => setDensity(dense ? "comfortable" : "compact")} aria-label={dense ? "Comfortable rows" : "Compact rows"} title={dense ? "Comfortable rows" : "Compact rows"}>
            {dense ? <Rows3 /> : <Rows4 />}
          </Button>
          {onExport && (
            <Button variant="outline" size="sm" className="h-9" onClick={() => onExport(sorted.map((r) => r.original))} disabled={loading || rows.length === 0}>
              <Download /> <span className="hidden lg:inline">{exportLabel}</span>
            </Button>
          )}
        </div>
      </div>

      {bulkActions && selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <span className="font-medium">{selected.length} selected</span>
          <div className="flex flex-wrap gap-2">{bulkActions(selected, () => setSelection({}))}</div>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSelection({})}>
            Clear selection
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-card">
        <Table className={cn(dense ? "[&_td]:py-1.5 [&_th]:h-9" : "[&_td]:py-2.5")}>
          <TableHeader className="bg-muted/40">
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((h) => {
                  const sort = h.column.getIsSorted();
                  const meta = h.column.columnDef.meta as { align?: "right" } | undefined;
                  return (
                    <TableHead key={h.id} className={cn("text-xs font-medium whitespace-nowrap text-muted-foreground", meta?.align === "right" && "text-right")}>
                      {h.isPlaceholder ? null : h.column.getCanSort() ? (
                        <button
                          type="button"
                          className={cn("inline-flex items-center gap-1 hover:text-foreground", meta?.align === "right" && "flex-row-reverse")}
                          onClick={h.column.getToggleSortingHandler()}
                          title="Sort the loaded rows"
                        >
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {sort === "asc" ? <ArrowUp className="size-3" /> : sort === "desc" ? <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-40" />}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i} className="hover:bg-transparent">
                  {table.getVisibleLeafColumns().map((c) => (
                    <TableCell key={c.id}>
                      <Skeleton className="h-4 w-full max-w-32" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : pageRows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={table.getVisibleLeafColumns().length}>
                  {filtered || search?.value ? (
                    <EmptyState
                      icon={Search}
                      title="Nothing matches these filters"
                      body="Try a different search or clear the filters."
                      action={onClearFilters && <Button variant="outline" size="sm" onClick={onClearFilters}>Clear filters</Button>}
                    />
                  ) : (
                    <EmptyState icon={empty?.icon} title={empty?.title ?? "Nothing here yet"} body={empty?.body} />
                  )}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() ? "selected" : undefined}
                  className={cn((rowHref || onRowClick) && "cursor-pointer")}
                  onClick={
                    rowHref
                      ? (e) => (e.metaKey || e.ctrlKey ? window.open(rowHref(row.original), "_blank") : router.push(rowHref(row.original)))
                      : onRowClick
                        ? () => onRowClick(row.original)
                        : undefined
                  }
                  tabIndex={rowHref || onRowClick ? 0 : undefined}
                  onKeyDown={
                    rowHref ? (e) => e.key === "Enter" && router.push(rowHref(row.original)) : onRowClick ? (e) => e.key === "Enter" && onRowClick(row.original) : undefined
                  }
                >
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as { align?: "right" } | undefined;
                    return (
                      <TableCell key={cell.id} className={cn("text-sm", meta?.align === "right" && "text-right")}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <span>Rows per page</span>
          <Select
            value={String(pageSize)}
            onValueChange={(v) => {
              setPageSize(Number(v));
              setPage(0);
            }}
          >
            <SelectTrigger size="sm" className="h-8 w-20">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pageSizes.map((s) => (
                <SelectItem key={s} value={String(s)}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {paging?.status === "LoadingMore" && <Loader2 className="size-4 animate-spin" />}
        </div>
        <Pagination className="mx-0 w-auto justify-end">
          <PaginationContent>
            <PaginationItem>
              <span className="num px-2 text-xs">
                Page {page + 1}
                {!canMore && sorted.length > 0 ? ` of ${Math.max(1, Math.ceil(sorted.length / pageSize))}` : ""}
                {sorted.length > 0 && ` · ${sorted.length.toLocaleString("en-IN")}${canMore ? "+" : ""} rows`}
              </span>
            </PaginationItem>
            <PaginationItem>
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
            </PaginationItem>
            <PaginationItem>
              <Button variant="outline" size="sm" disabled={!hasNext} onClick={next}>
                Next
              </Button>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>
    </div>
  );
}
