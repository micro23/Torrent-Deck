import { Column } from "@renderer/app/services/column";
import { IAugmentedJQuery, IScope, IWindowService } from "angular";

export interface SortingOptions {
    defaultSortKey?: string;
    defaultSortOrder?: boolean;
    sortKeyPrefix?: string;
    sortOrderPrefix?: string;
}

export interface SortChange<TSortKey = string> {
    sortKey: TSortKey;
    descending: boolean;
    secondary?: TSortKey;
    secondaryDescending?: boolean;
}

export interface SortHeader {
    readonly sortKey: string;
    setSortState(change: SortChange): void;
}

const DEFAULT_SORT_KEY = "dateAdded";
const DEFAULT_SORT_ORDER = true;
const DEFAULT_SORT_KEY_PREFIX = "sort_key";
const DEFAULT_SORT_ORDER_PREFIX = "sort_desc";

function getStorageKey(prefix: string, mode: string) {
    return `${prefix}.${mode}`;
}

export function loadSortingState($window: IWindowService, mode: string, options: SortingOptions = {}) {
    const defaultSortKey = options.defaultSortKey || DEFAULT_SORT_KEY;
    const defaultSortOrder = options.defaultSortOrder ?? DEFAULT_SORT_ORDER;
    const sortKeyPrefix = options.sortKeyPrefix || DEFAULT_SORT_KEY_PREFIX;
    const sortOrderPrefix = options.sortOrderPrefix || DEFAULT_SORT_ORDER_PREFIX;
    const sortKey = $window.localStorage.getItem(getStorageKey(sortKeyPrefix, mode));
    const sortOrder = $window.localStorage.getItem(getStorageKey(sortOrderPrefix, mode));

    return {
        sortKey: sortKey && typeof sortKey === "string" ? sortKey : defaultSortKey,
        sortOrder: sortOrder ? sortOrder === "true" : defaultSortOrder,
    };
}

export function saveSortingState(
    $window: IWindowService,
    mode: string,
    key: string,
    order: boolean,
    options: SortingOptions = {},
) {
    const sortKeyPrefix = options.sortKeyPrefix || DEFAULT_SORT_KEY_PREFIX;
    const sortOrderPrefix = options.sortOrderPrefix || DEFAULT_SORT_ORDER_PREFIX;

    $window.localStorage.setItem(getStorageKey(sortKeyPrefix, mode), key);
    $window.localStorage.setItem(getStorageKey(sortOrderPrefix, mode), String(order));
}

export class SortingController {
    static $inject = ["$window", "$scope"];

    libraryColumns?: Column[];

    mode!: string;
    defaultSortKey?: string;
    defaultSortOrder?: boolean;
    sortKeyPrefix?: string;
    sortOrderPrefix?: string;
    onSortChange?: (locals: { $event: SortChange }) => void;

    private readonly headers = new Set<SortHeader>();
    private initialized = false;
    private state!: SortChange;

    constructor(private $window: IWindowService, private $scope: IScope) {
        $scope.$on("library:sort", (_event, state: SortChange) => {
            if (this.libraryColumns?.some(column => column.attribute === state.sortKey)) {
                this.apply({ ...state, secondary: state.secondary !== state.sortKey ? state.secondary : undefined });
            }
        });
    }

    $onInit() {
        this.initialized = true;
        this.loadState();
    }

    $onChanges() {
        if (this.initialized) {
            this.loadState();
        }
    }

    register(header: SortHeader) {
        this.headers.add(header);
        if (this.state) {
            header.setSortState(this.state);
            if (header.sortKey === this.state.sortKey) {
                this.emitState();
            }
        }
    }

    unregister(header: SortHeader) {
        this.headers.delete(header);
    }

    // Older preferences store whether to use the column's native comparator.
    // Numeric columns default to largest first, names and queue to smallest first.
    private defaultDescending(key: string) {
        const sort = this.libraryColumns?.find(column => column.attribute === key)?.sort;
        return sort !== Column.ALPHABETICAL && sort !== Column.NATURAL_NUMBER_ASC;
    }

    select(sortKey: string, shift: boolean) {
        const primary = this.state.sortKey === sortKey;
        if (shift && this.libraryColumns) {
            const secondaryDescending = this.state.secondary === sortKey
                ? !this.state.secondaryDescending : this.defaultDescending(sortKey);
            this.apply({ ...this.state, secondary: primary ? undefined : sortKey, secondaryDescending });
        } else {
            this.apply({ sortKey, descending: primary ? !this.state.descending : this.defaultDescending(sortKey) });
        }
        this.$scope.$applyAsync();
    }

    private apply(change: SortChange) {
        this.state = change;
        const nativeOrder = this.defaultDescending(change.sortKey) === change.descending;
        try {
            saveSortingState(this.$window, this.mode, change.sortKey, nativeOrder, this.getOptions());
            if (this.libraryColumns) {
                const key = getStorageKey("sort_then", this.mode);
                if (change.secondary) this.$window.localStorage.setItem(key, JSON.stringify(change));
                else this.$window.localStorage.removeItem(key);
            }
        } catch { /* A full profile can still sort this session. */ }
        this.renderState();
        this.emitState();
    }

    private loadState() {
        const { sortKey, sortOrder } = loadSortingState(this.$window, this.mode, this.getOptions());
        this.state = { sortKey, descending: this.defaultDescending(sortKey) === sortOrder };
        if (this.libraryColumns) {
            try {
                const saved = JSON.parse(this.$window.localStorage.getItem(getStorageKey("sort_then", this.mode)) || "null");
                if (saved?.sortKey === sortKey && saved.secondary !== sortKey && typeof saved.secondaryDescending === "boolean"
                    && this.libraryColumns.some(column => column.attribute === saved.secondary)) {
                    this.state.secondary = saved.secondary;
                    this.state.secondaryDescending = saved.secondaryDescending;
                }
            } catch { /* Ignore damaged secondary preferences. */ }
        }
        this.renderState();
        if (this.libraryColumns?.length || Array.from(this.headers).some(header => header.sortKey === sortKey)) {
            this.emitState();
        }
    }

    private renderState() {
        this.headers.forEach((header) => header.setSortState(this.state));
    }

    private emitState() {
        this.onSortChange?.({ $event: this.state });
    }

    private getOptions(): SortingOptions {
        return {
            defaultSortKey: this.defaultSortKey,
            defaultSortOrder: this.defaultSortOrder,
            sortKeyPrefix: this.sortKeyPrefix,
            sortOrderPrefix: this.sortOrderPrefix,
        };
    }
}

export class SortHeaderController implements SortHeader {
    static $inject = ["$element", "$window"];

    sortKey!: string;
    disabled?: boolean;

    private sorting?: SortingController;
    private currentState?: SortChange;
    private isDragging = false;
    private readonly column: JQuery;
    private readonly windowElement: JQuery<IWindowService>;

    constructor($element: IAugmentedJQuery, $window: IWindowService) {
        this.column = $($element);
        this.windowElement = $($window);
    }

    $onInit() {
        this.column.on("mousedown", this.onMouseDown);
        this.column.on("mouseup", this.onMouseUp);
        this.column.on("keydown", this.onKeyDown);
        this.render();
    }

    $onDestroy() {
        this.sorting?.unregister(this);
        this.column.off("mousedown", this.onMouseDown);
        this.column.off("mouseup", this.onMouseUp);
        this.column.off("keydown", this.onKeyDown);
        this.windowElement.off("mousemove", this.onWindowMouseMove);
    }

    connect(sorting: SortingController) {
        this.sorting = sorting;
        sorting.register(this);
    }

    setInputs(sortKey: string, disabled: boolean) {
        this.sortKey = sortKey;
        this.disabled = disabled;
        this.render();
    }

    setSortState(change: SortChange) {
        this.currentState = change;
        this.render();
    }

    private readonly onMouseDown = (event: JQuery.TriggeredEvent) => {
        if (this.disabled || $(event.target).closest(".rz-handle, button, input").length) {
            return;
        }
        this.isDragging = false;
        this.windowElement.one("mousemove", this.onWindowMouseMove);
    };

    private readonly onWindowMouseMove = () => {
        this.isDragging = true;
    };

    private readonly onMouseUp = (event: JQuery.TriggeredEvent) => {
        const wasDragging = this.isDragging;
        this.isDragging = false;
        this.windowElement.off("mousemove", this.onWindowMouseMove);
        if (!this.disabled && !wasDragging && !$(event.target).closest(".rz-handle, button, input").length) {
            this.sorting?.select(this.sortKey, event.shiftKey);
        }
    };

    private readonly onKeyDown = (event: JQuery.TriggeredEvent) => {
        if (this.disabled || event.target !== this.column[0] || !["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        this.sorting?.select(this.sortKey, event.shiftKey);
    };

    private render() {
        const primary = !this.disabled && !!this.sortKey && this.currentState?.sortKey === this.sortKey;
        const secondary = !this.disabled && !!this.sortKey && this.currentState?.secondary === this.sortKey;
        const isActive = primary || secondary;
        const descending = isActive && (primary ? this.currentState.descending : this.currentState.secondaryDescending);
        if (this.sorting?.libraryColumns) {
            this.column.attr("data-sort-priority", secondary ? "2" : primary ? "1" : null);
            this.column.attr("aria-description", secondary
                ? `Second sort, ${descending ? "descending" : "ascending"}. Shift Enter to reverse.`
                : "Enter to sort. Shift Enter to set or clear the second sort.");
        }
        const icon = this.column.children(".sorting.icon");

        if (this.disabled) {
            icon.remove();
        } else if (!icon.length) {
            this.column.append('<i class="ui sorting icon" aria-hidden="true"></i>');
        }

        this.column.toggleClass("sorting-disabled", this.disabled === true);
        this.column.toggleClass("sortdown", descending);
        this.column.toggleClass("sortup", isActive && !descending);
        this.column.attr("aria-disabled", this.disabled === true ? "true" : "false");
        this.column.attr("aria-sort", primary ? (descending ? "descending" : "ascending") : "none");
    }
}
