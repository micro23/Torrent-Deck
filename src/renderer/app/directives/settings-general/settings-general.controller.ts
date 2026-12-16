import { DECK_SPORTS_CLUBS, DECK_THEME_CATEGORIES } from "@shared/deck-themes";

export class SettingsGeneralController {
    settings: any;
    themes: any[];
    platform: any;
    general: any;

    themeSearch = "";

    visibleThemeCategories() {
        return DECK_THEME_CATEGORIES.filter(category => this.categoryThemes(category).length > 0);
    }

    categoryThemes(category: typeof DECK_THEME_CATEGORIES[number]) {
        const normalized = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’']/g, "").toLowerCase();
        const terms = normalized(this.themeSearch.trim()).split(/\s+/);
        return (this.themes || []).filter(theme => {
            if (!category.themes.includes(theme.basename)) return false;
            const club = DECK_SPORTS_CLUBS[theme.basename as keyof typeof DECK_SPORTS_CLUBS];
            const text = normalized([theme.theme, theme.basename, category.label, club?.name, club?.city, club?.sport].join(" "));
            return terms.every(term => text.includes(term));
        });
    }

    navigateGallery(event: KeyboardEvent) {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
        const current = event.currentTarget as HTMLButtonElement;
        const gallery = current.closest(".deck-theme-gallery");
        if (!gallery) return;
        const cards = Array.from(gallery.querySelectorAll<HTMLButtonElement>(".deck-theme-preview"));
        const index = cards.indexOf(current);
        let target: HTMLButtonElement | undefined;
        if (event.key === "Home" || event.key === "End") {
            target = event.key === "Home" ? cards[0] : cards[cards.length - 1];
        } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            target = cards[index + (event.key === "ArrowRight" ? 1 : -1)];
        } else {
            const rect = current.getBoundingClientRect();
            const direction = event.key === "ArrowDown" ? 1 : -1;
            const candidates = cards.map(card => ({ card, box: card.getBoundingClientRect() }))
                .filter(({ box }) => (box.top - rect.top) * direction > 2)
                .sort((a, b) => Math.abs(a.box.top - rect.top) - Math.abs(b.box.top - rect.top)
                    || Math.abs(a.box.left - rect.left) - Math.abs(b.box.left - rect.left));
            target = candidates[0]?.card;
        }
        event.preventDefault();
        target?.focus();
    }

    themePreview(theme: any) {
        const basename = theme.basename === "system" ? "dark" : theme.basename;
        return `${basename}-optimized.webp`;
    }

    chooseTheme(theme: any) {
        this.settings.ui.theme = theme.basename;
    }

    jumpToSelected(event: MouseEvent) {
        const gallery = (event.currentTarget as HTMLElement).closest(".deck-theme-gallery");
        this.themeSearch = "";
        requestAnimationFrame(() => {
            // System follows the OS palette and has no gallery thumbnail.
            const selected = gallery?.querySelector<HTMLElement>(".deck-theme-preview.is-selected");
            selected?.scrollIntoView({ block: "center" });
            selected?.focus({ preventScroll: true });
        });
    }

    jumpToCategory(event: MouseEvent, categoryId: string) {
        const button = event.currentTarget as HTMLButtonElement;
        const gallery = button.closest(".deck-theme-gallery");
        const heading = gallery?.querySelector<HTMLElement>(`#deck-theme-${categoryId}`);
        if (!gallery || !heading) return;
        const navHeight = button.parentElement?.offsetHeight || 0;
        gallery.scrollTop += heading.getBoundingClientRect().top - gallery.getBoundingClientRect().top - navHeight - 6;
        heading.focus({ preventScroll: true });
    }

    checkForUpdates() {
        void window.electorrent.updates.check(true);
    }
}
