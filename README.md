<div align="center">
  <img width="100" height="100" alt="obsidian-job-application-tracker-plugin" src="https://github.com/user-attachments/assets/262f8924-47ba-4e8a-aa38-161a360fd80a" />

# Sheet Views | Obsidian Plugin

[`Version 0.3.5`](https://github.com/arzen1kos/obsidian-sheet-view/wiki/Home/31be555f3e85a319eed41a77e8979c7f41d95c47)

Excel-like sheets with typed columns, filtering, sorting, colour-coded workflows, metrics, canvas-node linking, configurable view layouts, and table, gallery, kanban, and calendar views.

</div>

---

## ◆ Features

<details>
<summary>What's new in <code>v0.3.5</code>?</summary>
<h4>Data Management</h4>
<ul>
  <li>CSV import support</li>
  <li>CSV export support</li>
  <li>CSV header row detection</li>
  <li>Column matching during import</li>
  <li>Import column mapping wizard</li>
  <li>Import column exclusion options</li>
  <li>Automatic new-column creation</li>
  <li>Improved type preservation during imports</li>
</ul>

<h4>Performance</h4>
<ul>
  <li>Pagination support for large sheets</li>
  <li>Configurable page size</li>
  <li>Default page size of 25 rows</li>
  <li>Pagination applies after filtering</li>
  <li>Improved rendering performance for large datasets</li>
  <li>Reduced DOM load for large job-tracking sheets</li>
</ul>

<h4>Website Field Improvements</h4>
<ul>
  <li>Website column now uses a compact globe icon</li>
  <li>Click to open link</li>
  <li>Right-click to edit URL</li>
  <li>Optional display-name mapping</li>
  <li>Display labels can be sourced from another column (e.g. Role)</li>
  <li>Falls back to URL when the mapped value is empty</li>
  <li>Stored URLs remain unchanged</li>
</ul>

<h4>Table Improvements</h4>
<ul>
  <li>Fixed Website column sizing behaviour</li>
  <li>Website cells can now shrink correctly</li>
  <li>Long URLs no longer force table expansion</li>
  <li>Pagination controls moved to a dedicated table footer</li>
  <li>Footer remains separate from horizontal table scrolling</li>
</ul>

<h4>Salary Field Improvements</h4>

<p>
  Salary fields now support structured compensation formats.
</p>

<p>Example:</p>

<pre><code>$200,000 - $220,000 + super + ESOP</code></pre>

<p>Stored internally as:</p>

<ul>
  <li>Minimum Salary</li>
  <li>Maximum Salary</li>
  <li>Compensation Notes</li>
</ul>

<p>Supports:</p>

<ul>
  <li>Fixed salaries</li>
  <li>Salary ranges</li>
  <li>Superannuation notes</li>
  <li>Equity / ESOP notes</li>
  <li>Additional compensation details</li>
</ul>

<h4>URL &amp; Link Rendering</h4>
<ul>
  <li>Improved Website display handling</li>
  <li>Consistent behaviour across all views</li>
  <li>Better handling of long URLs</li>
  <li>Improved link accessibility</li>
</ul>

<h4>Canvas Integration</h4>
<ul>
  <li>Canvas node linking</li>
  <li>Custom node labels</li>
  <li>Existing link remapping preserved</li>
  <li>Canvas workflows remain fully backward compatible</li>
</ul>
</details>

### ◧ Multiple Database Views

Switch seamlessly between multiple representations of the same data:

- **Table View**
- **Gallery View**
- **Kanban View**
- **List View**
- **Calendar View**

All views operate on the same underlying sheet and stay synchronised.

### Pagination

Table, Gallery, Kanban, List, and Calendar views show 25 filtered and sorted entries per page by default. Choose 10, 25, 50, 100, or 250 entries per page; the page size is saved with the sheet. Pagination stays in the view footer, outside the horizontally scrolling content. Metrics continue to use all rows matching the current filters.

### CSV Import and Export

Use **Export CSV** to export every row and column in the current sheet, regardless of active filters or sorting. **Import CSV** previews row counts and conversion warnings before you append rows to the open sheet or create a separate `.osheet`. Choose whether the first row contains column names, then map each CSV column to an existing column, a new column, or exclude it. Existing rows are not overwritten. Export preserves ISO dates, URLs, and note/canvas links. Multi-select values use semicolons as separators, with delimiter characters escaped.

---

### ◫ Flexible Columns

Supported field types:

- Text
- URL
- List (single)
- List (multiple)
- Date
- Salary Range (NZD)
- Obsidian Link

Salary ranges store minimum, maximum, and a free-form note, for example `$200,000 - $220,000 + super + ESOP`. The Website column uses a globe icon: click to open its URL, or right-click to edit it. Table columns can be resized.

Columns can be:

- Added
- Renamed
- Deleted
- Reordered
- Resized

Changes persist automatically and remain compatible across all views.

---

### ◉ Default Job Application Template

New sheets are pre-configured with a practical job-tracking schema:

| Field | Type |
|---------|---------|
| Category | List (single) |
| Date Applied | Date |
| Status | List (single) |
| Priority | List (single) |
| Gaps | List (multiple) |
| Date Posted | Date |
| Website | URL |
| Role | Text |
| Company | Text |
| Address | Text |
| Location | List (single) |
| Job Type | List (single) |
| Mode | List (single) |
| Salary | Salary range with note (NZD) |
| Contacts | Text |
| Tech Stack | List (multiple) |
| Note | Canvas Node Link |

All fields remain fully customisable.

---

### ◈ Colour-Coded Statuses

Single-select and multi-select fields support:

- Consistent colours per column
- Status chips
- Kanban lane colouring
- Gallery indicators
- Calendar indicators

Colour settings persist with the sheet.

---

### ⌕ Filtering & Sorting

Powerful data exploration tools:

- Multiple filters
- Multiple filter operators
- Persistent sorting
- Ascending and descending sorts
- Visual filter state indicators
- Column-specific filtering
- Sort persistence

---

### ▦ Row & Column Management

#### Columns

- Resize columns by dragging borders
- Reorder columns via drag-and-drop
- Add new columns
- Remove columns
- Change column types

#### Rows

- Add rows anywhere
- Insert rows between existing rows
- Drag-and-drop manual ordering
- Edit rows via detail modal
- Persistent manual ordering

#### Deferred Sorting

When a sort is active:

- Manual edits preserve visible row order
- New rows can be inserted anywhere
- Sorts become marked as stale
- Use **Reapply Sort** to restore sorted order

This allows manual organisation without losing sorting preferences.

#### Column Configuration

Column menus allow additional per-column settings:

- Rename
- Change type
- Sort ascending
- Sort descending
- Filter by column
- Configure display name (URL columns)
- Reorder columns
- Delete columns

Display-name mappings are stored with the sheet and work across all views.

---

### ◰ Metrics Dashboard

Built-in KPI cards provide quick insight into your data.

Metrics include:

- Total Applications
- Submitted
- Wishlist
- Active Pipeline
- Offers
- Contacts
- Interviews
- Response Rate

Metrics automatically respect active filters.

---

### ◩ Configurable Views

Gallery, Kanban, and Calendar views can be customised independently.

Configure:

- Visible fields
- Field order
- View-specific layouts

#### Gallery

- Custom card title field
- Company-focused display
- Contact information support

#### Kanban

- Configurable card content
- Status-based organisation
- Drag-and-drop workflow updates

#### Calendar

- Custom display title templates
- Configurable date priorities
- Flexible event naming

---

### ⛓ Notes & Canvas Integration

Link rows directly to:

- Notes
- Canvas files
- Individual canvas nodes

Features:

- Canvas-aware links
- Custom display labels
- Node navigation
- Automatic link remapping during file renames

The plugin links existing notes and canvases and does not create new canvas files or nodes.

---

### ⌘ URL Support

URL fields automatically become clickable links.

Features:

- Opens externally in your default browser
- Preserves normal text behaviour for non-URLs
- Works throughout Table, Gallery, Kanban, and Calendar views
- Supports custom display names using another column

#### Custom URL Display Names

Any Website column can use another column's value as its display label.

Example:

| Role | Website |
|--------|--------|
| Software Engineer | https://company.com/job/123 |

Displayed result:

Software Engineer → clickable link to the stored URL

The underlying URL value remains unchanged and continues to support:

- filtering
- sorting
- searching
- metrics
- grouping
- exports

To configure:

1. Open Table View.
2. Click the **Website** column header.
3. Select **Customize display name...**
4. Choose a source column (for example **Role**).
5. Save.

The chosen column will be used as the link text across all renderers.

If the mapped value is empty, the plugin automatically falls back to displaying the URL itself.

---

### ♿ Accessibility & Mobile Support

- Keyboard-friendly controls
- ARIA-compliant interactive elements
- Responsive layouts
- Mobile-friendly views

---

## ➜ Installation

### Install from Source

1. Clone this repository.

2. Install dependencies:

```bash
npm install
```

3. Create a `.env` file in the project root:

```env
OBSIDIAN_PLUGIN_PATH=C:/path/to/vault/.obsidian/plugins/sheet-views
```

Example:

```env
OBSIDIAN_PLUGIN_PATH=C:/Users/YourName/Documents/MyVault/.obsidian/plugins/sheet-views
```

4. Add the deployment script to `package.json`:

```json
{
  "scripts": {
    "deploy-plugin": "node -e \"const fs=require('fs');require('dotenv').config();const path=process.env.OBSIDIAN_PLUGIN_PATH;if(!path)throw new Error('OBSIDIAN_PLUGIN_PATH not set');['main.js','manifest.json','styles.css'].forEach(f=>fs.copyFileSync(f,path+'/'+f));console.log('Plugin deployed to '+path);\""
  }
}
```

5. Deploy the plugin:

```bash
npm run deploy-plugin
```

The script copies:

- `main.js`
- `manifest.json`
- `styles.css`

into the Obsidian plugin directory specified in `.env`.

6. Open Obsidian.

7. Enable **Sheet Views** under:

```text
Settings → Community Plugins
```

---

### Development Workflow

After making changes:

```bash
npm run deploy-plugin
```

This immediately updates the plugin files inside your vault without requiring any manual copying.

A typical development workflow is:

```bash
npm install
npm run deploy-plugin
```

Then reload Obsidian or reload Community Plugins to test changes.

## ⚙ Settings

### Calendar

Configure:

- Week starts on Monday
- Week starts on Sunday
- Week starts on Saturday

---

### View Configuration

Configure independently for each view:

#### Gallery

- Title field
- Visible fields
- Field ordering

#### Kanban

- Visible fields
- Field ordering

#### Calendar

- Display title template
- Visible fields
- Date priority ordering

---

### Metrics

Metrics support configurable field mappings for:

- Status
- Contacts
- Interviews

Mappings continue to function even if columns are renamed.

## ◫ Data Storage

Sheets are stored as lightweight .osheet files.

Benefits:

Portable
Human-readable
Version-control friendly
No external database required
Backwards compatible with previous Sheet Views data

All view settings, filters, sorting, layouts, colours, and metrics configurations are stored inside the sheet.

---

## ☰ License

MIT © [arzen1kos](https://github.com/arzen1kos)
