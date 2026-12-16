/** Page the current sort order, keeping the active page valid across live refreshes. */
export class DetailPages<T> {
    query = ""
    page = 1
    count = 0
    pages = 1
    pageNumbers = [1]
    rows: T[] = []
    private sorted: T[] = []

    constructor(
        private searchable: (item: T) => string,
        private include?: (item: T) => boolean,
    ) {}

    update(sorted: T[]) {
        this.sorted = sorted
        this.refresh(this.page)
    }

    refresh(page: number) {
        const terms = this.query.trim().normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean)
        const matches = terms.length || this.include ? this.sorted.filter(item => {
            if (this.include && !this.include(item)) return false
            if (!terms.length) return true
            const text = this.searchable(item).normalize("NFC").toLowerCase()
            return terms.every(term => text.includes(term))
        }) : this.sorted
        this.count = matches.length
        this.pages = Math.max(1, Math.ceil(this.count / 50))
        if (this.pages !== this.pageNumbers.length) this.pageNumbers = Array.from({ length: this.pages }, (_, index) => index + 1)
        this.page = Math.min(this.pages, Math.max(1, page))
        this.rows = matches.slice((this.page - 1) * 50, this.page * 50)
    }
}

export function scrollDetailsToTop(element: HTMLElement) {
    const viewport = element.querySelector(".torrent-details-table-content")
    if (viewport) viewport.scrollTop = 0
}
