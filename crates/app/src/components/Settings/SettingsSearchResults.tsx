import type { CSSProperties } from "react";
import { SETTINGS_SECTIONS, type SettingEntry } from "./settingsRegistry";
import { searchSettings } from "./settingsSearch";

export function SettingsSearchResults({ query, onPick }: { query: string; onPick: (entry: SettingEntry) => void }) {
  const results = searchSettings(query);
  if (results.length === 0) {
    return (
      <div className="settings-search-empty" role="status">
        No settings match “{query.trim()}”.
      </div>
    );
  }
  return (
    <div className="settings-search-results">
      <p className="settings-search-count" role="status">
        {results.length} {results.length === 1 ? "setting" : "settings"}
      </p>
      {SETTINGS_SECTIONS.map((section) => {
        const hits = results.filter((r) => r.section === section.id);
        if (hits.length === 0) return null;
        const Icon = section.icon;
        return (
          <section key={section.id} className="settings-search-group" aria-label={section.label}>
            <h3 className="settings-search-group-title">
              <span className="settings-icon-tile settings-icon-tile--small" style={{ "--section-color": section.color } as CSSProperties} aria-hidden="true">
                <Icon size={12} strokeWidth={2.4} />
              </span>
              {section.label}
            </h3>
            <ul className="settings-search-list">
              {hits.map((entry) => (
                <li key={entry.id}>
                  <button type="button" className="settings-search-item" onClick={() => onPick(entry)}>
                    <span className="settings-search-item-label">{entry.label}</span>
                    <span className="settings-search-item-card">{entry.card}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
