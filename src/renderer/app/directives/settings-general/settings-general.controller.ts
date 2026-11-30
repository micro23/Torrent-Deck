import { DECK_THEME_CATEGORIES } from "@shared/deck-themes";

export class SettingsGeneralController {
    settings: any;
    themes: any[];
    platform: any;
    general: any;

    themeCategories = DECK_THEME_CATEGORIES;

    categoryThemes(category: typeof DECK_THEME_CATEGORIES[number]) {
        return this.deckThemes().filter((theme) => category.themes.includes(theme.basename));
    }

    deckThemes() {
        return (this.themes || []).filter((theme) => theme.basename !== "system");
    }

    themePreview(theme: any) {
        const basename = theme.basename === "system" ? "dark" : theme.basename;
        return `${basename}-optimized.webp`;
    }

    chooseTheme(theme: any) {
        this.settings.ui.theme = theme.basename;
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
