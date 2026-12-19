# Tool Rental Scheduling in React (Open Source)

This is the code repository for the [Tool Rental Scheduling in React (Open Source)](https://code.daypilot.org/43705/tool-rental-scheduling-in-react-open-source) tutorial by [DayPilot](https://www.daypilot.org/).

## Description

A browser-only React and TypeScript sample for tool rental scheduling. The staff timeline and the public booking calendar use the same local demo inventory and reservations.

- Compare scheduled reservations with actual pickups and returns on the fleet timeline.
- Move and resize reservations, block maintenance time, and find the next available unit by model.
- Book from the public calendar using model-level availability and pickup and return times.
- Uses the [DayPilot Lite React Scheduler](https://doc.daypilot.org/scheduler/react/) and [React date picker](https://doc.daypilot.org/navigator/react/). The repository was scaffolded with [DayPilot UI Builder](https://builder.daypilot.org/).

## AI assistants

Connect to official DayPilot tools using the Streamable HTTP MCP endpoint
<https://mcp.daypilot.org/mcp>. See [setup and HTTP alternatives](https://mcp.daypilot.org/)
and [machine-readable discovery](https://mcp.daypilot.org/llms.txt).
Follow this project's [AGENTS.md](AGENTS.md) for its exact typings path and edition constraints.

- References: use `search` and `fetch` to find and read official documentation,
  API members and examples; preserve edition qualifications and source URLs.
- Packages: use `resolve_package` to look up current official releases when an
  installation or upgrade is requested. Pro installation guidance supplies a
  trial; preserve any existing licensed dependency.
- Themes: use `theme_manifest`, then `render_theme` with its revision and a
  unique prefix. Load the returned CSS globally and set the component's `theme`
  to that prefix; check compatibility with the installed component.
- New projects: use `builder_catalog`, `validate_project`, then `generate_project`
  only when deliberately creating a new application. Follow the linked MCP
  contract for the validated specification, download and verification; extract
  into a new directory. Validation does not install, build or run the app.

Before applying current documentation, inspect the installed edition, version,
and TypeScript definitions (package metadata/lockfiles or the bundled runtime).
Current documentation does not establish support in older installed versions.
Preserve this application's framework setup, edition, dependencies and lockfiles
unless a dependency change is requested. A current-release lookup does not
itself authorize an upgrade. Builder creates a fresh project; it does not patch
or merge this application.

## Run locally

Requires Node.js 24.18.0 or later. Install the locked dependencies and open the URL printed by Vite.

```sh
npm ci
npm run dev
```

The sample stores changes in this browser. **Demo data** in the staff sidebar restores the sample inventory and reservations.

## Project commands

- Test the rental rules and browser service with `npm test`.
- Check TypeScript with `npm run typecheck`.
- Build the static app into `dist/` with `npm run build`.
- Preview the production build with `npm run preview`.

## License

The tutorial source uses the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attribution and [third-party module information](licenses-thirdparty/modules.txt) for dependency licenses.
