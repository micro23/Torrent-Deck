import general from "../settings-general/settings-general.template.html"
import connection from "../connection-form/connection-form.template.html"
import layout from "../settings-layout/settings-layout.template.html"
import servers from "../settings-servers/settings-servers.template.html"
import advanced from "../settings-advanced/settings-advanced.template.html"
import about from "../settings-about/settings-about.template.html"
import uploads from "../torrent-upload-form/torrent-upload-form.template.html"
import { columnPresets } from "../settings-layout/settings-layout.controller"

// Only the current section is mounted. Index the labels in the bundled
// templates so search never reads account details or unsaved form values.
export function preferenceIndex(linux: boolean) {
    const index: Record<string, string> = {}
    for (const [id, html] of Object.entries({ general, connection, layout, servers, advanced: advanced + uploads, about })) {
        const template = document.createElement("template")
        template.innerHTML = html
        const section = template.content
        if (linux) section.querySelectorAll('[ng-if="!ctl.platform.linux()"]').forEach(card => card.remove())
        const titles = Array.from(section.querySelectorAll("[title]"), node => node.getAttribute("title"))
        index[id] = [section.textContent, ...titles].join(" ").replace(/{{.*?}}/g, " ").toLowerCase()
    }
    index.layout += " " + columnPresets.map(preset => preset.label).join(" ").toLowerCase()
    return index
}

export function preferenceTerms(query: string) {
    return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

export function matchingControl(section: HTMLElement, terms: string[]) {
    // Match a single card, field, or row before falling back to the section.
    const rows = section.querySelectorAll<HTMLElement>(
        ".ui.card, .field, .column-presets button, .tracker-icon-option, tr, #page-settings-advanced-options > [data-role], h5",
    )
    const target = terms.length && Array.from(rows).find(row => {
        const label = row.textContent.toLowerCase()
        return terms.every(term => label.includes(term))
    })
    return target || section.querySelector<HTMLElement>("h1")
}
