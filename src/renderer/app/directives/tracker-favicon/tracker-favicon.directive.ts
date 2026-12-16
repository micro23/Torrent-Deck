import type { IAugmentedJQuery, IAttributes, IDirective, IDirectiveFactory, IScope } from "angular"
import { subscribeTrackerIcon, trackerBadge, trackerIconsEnabled } from "./favicon-candidates"

export class TrackerFaviconDirective implements IDirective {
    restrict = "A"

    static getInstance(): IDirectiveFactory {
        return () => new TrackerFaviconDirective()
    }

    link(scope: IScope, element: IAugmentedJQuery, attrs: IAttributes) {
        let unsubscribe: (() => void) | undefined
        let value: string
        function render() {
            unsubscribe?.()
            unsubscribe = undefined
            const badge = trackerBadge(value || "")
            element.empty().prop("hidden", !badge)
            if (!badge) return
            element.attr("role", "img").attr("aria-label", `${badge.host} tracker`).attr("title", badge.host)
            element.addClass("tracker-favicon-fallback").text(badge.letters)
            if (!badge.url || !trackerIconsEnabled()) return
            const img = element[0].ownerDocument.createElement("img")
            const loaded = () => element.empty().removeClass("tracker-favicon-fallback").append(img)
            img.addEventListener("load", loaded)
            img.alt = ""
            const release = subscribeTrackerIcon(badge.url, src => { img.src = src })
            unsubscribe = () => {
                img.removeEventListener("load", loaded)
                release()
            }
        }
        scope.$watch(attrs.trackerFavicon, (next: string) => {
            value = next
            render()
        })
        scope.$on("tracker-icons:changed", render)
        scope.$on("$destroy", () => unsubscribe?.())
    }
}
