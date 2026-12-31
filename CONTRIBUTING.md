# Contributing to Meshery.io
You want to contribute to the project? Yay! 🎈 Please do. 🎈

## Issues & Pull Requests

### Creating an Issue

Before **creating** an Issue, i.e., for `features`/`bugs`/`improvements`, please follow these steps:


1. Search existing Issues before creating a new Issue (look to see if the Issue has already been created).
1. If it doesn't exist create a new Issue giving as much context as possible (please take note and select the correct Issue type, for example `bug`, `documentation` or `feature`).
1. If you wish to work on the Issue once it has been triaged, please include this in your Issue description.

### Working on an Issue

Before working on an existing Issue please follow these steps:

1. Comment asking for the Issue to be assigned to you.
1. To best position yourself for Issue assignment, we recommend that you:
    1. Confirm that you have read the CONTRIBUTING.md.
    1. Have a functional development environment (have built and are able to run the project; see [README.md](README.md#contributing-to-the-mesheryio-website)).
    1. Convey your intended approach to solving the issue.
    1. Put each of these items in writing in one or more comments.
1. After the Issue is assigned to you, you can start working on it.
1. In general, **only** start working on this Issue (and open a Pull Request) when it has been assigned to you. Doing so will prevent confusion, duplicate work that may go unaccepted, incidental stepping on toes, and the headache involved for maintainers and contributors alike as Issue assignments collide and heads bump together.
1. Reference the Issue in your Pull Request (for example `This PR fixes #123`) so that the corresponding Issue is automatically closed upon merge of your Pull Request.

> Notes:
>
> - Check the `Assignees` box at the top of the page to see if the Issue has been assigned to someone else before requesting this be assigned to you. If the Issue has a current Assignee, but appears to be inactive, politely inquire with the current Assignee as to whether they are still working on a solution and/or if you might collaborate with them.
> - Only request to be assigned an Issue if you know how to work on it.
> - If an Issue is unclear, ask questions to get more clarity before asking to have the Issue assigned to you; avoid asking "what do I do next? how do I fix this?" (see the preceding assignment guidance)
> - An Issue can be assigned to multiple people if you all agree to collaborate on the Issue (the Pull Request can contain commits from different collaborators).
> - Any Issue that has no activity after 2 weeks will be unassigned and reassigned to someone else.

### Submitting a Pull Request

When preparing a Pull Request against `master`, follow the repository's [pull request template](.github/PULL_REQUEST_TEMPLATE.md):

1. Follow the [local setup, serving, and validation steps](README.md#contributing-to-the-mesheryio-website) in `README.md` (`make site` to preview locally; after `npm ci` on Node.js 20 or newer and fetching `upstream/master` or `origin/master`, `make lint` for the ESLint/Prettier checks CI runs on changed JS (`.js`, `.mjs`, `.cjs`) and new CSS/SCSS files; and `npm test` for JavaScript unit tests in `test/`, which are not executed by CI).
1. Sign off every commit for the [Developer Certificate of Origin (DCO)](https://docs.meshery.io/project/contributing#general-contribution-flow) using `git commit -s -m "your commit message"`.
1. Prefix your PR title with the component in brackets (for example, `[Website]`, `[Catalog]`, or `[Docs]`).
1. Reference the related Issue in the PR description (for example, `This PR fixes #123`).

## Reviewing Pull Requests

We welcome everyone to review Pull Requests. It is a great way to learn, network, and support each other.

### DOs

- Use inline comments to explain your suggestions
- Use inline suggestions to propose changes
- Exercise patience and empathy while offering critiques of the works of others.

### DON'Ts

- Do not repeat feedback. This creates more noise than value (check the existing conversation); use GitHub reactions if you agree/disagree with a comment.
- Do not blindly approve Pull Requests to improve your GitHub contributors graph

## Style Guide
The Meshery.io site is built using Jekyll, Liquid, Sass/SCSS, and JavaScript.

- Follow [DESIGN.md](DESIGN.md) for visual design-system guidance (typography, spacing, contrast, and the UI change checklist).
- Register any new Sass partials added under `_sass/` in `css/screen.scss` using `@use`.

## Working with themes

To differentiate between light and dark theme components, the theme variables are defined in `_sass/rootvariables.scss`.




The `:root` selector defines the default CSS custom properties, while the `.dark-mode` selector overrides the relevant properties for dark mode. These variables control different styles, including text colors, background colors, image filters, and image backgrounds.

Use these predefined CSS custom properties when styling theme-dependent elements. Access them with the `var()` function, and avoid creating duplicate CSS variables.

### Example

To change the text color in CSS, you can use:

```css
color: var(--color-secondary-dark);
```

For standard text colors on light/dark page surfaces, use foreground tokens such as `--color-secondary-dark`, `--color-secondary-medium`, or `--color-secondary-light` (see `_sass/elements.scss`). Note that `--color-primary-light` is a surface/inverted color (`#fff` in light mode and `#212529` in dark mode), not a general text color.

To change the background color in CSS, you can use:

```css
background: var(--background-light);
```

Some CSS custom properties change automatically based on the selected theme when the `body` class changes, while others remain fixed. For example, `--background-primary` remains the same across themes, whereas `--background-light` has different values for light and dark themes.

## Changing images according to the theme
The Meshery.io website contains icons for various organizations, and these are set to change according to the website theme.

The format for SVG or other images is as follows:
```html
<img
  src="path/to/light-theme-image.svg"
  class="logo-dark-light"
  data-logo-for-dark="path/to/dark-theme-image.svg"
  data-logo-for-light="path/to/light-theme-image.svg"
  alt="Description of the image"
/>
```
The `logo-dark-light` class is queried by the theme-switching JavaScript in `_includes/header.html` (`document.querySelectorAll("#logo-dark-light, .logo-dark-light")`) to swap the image `src` between `data-logo-for-dark` and `data-logo-for-light` when the theme changes. Prefer `class="logo-dark-light"` rather than `id="logo-dark-light"` to avoid duplicate `id` attributes when multiple theme-aware images appear on the same page.

The images can be found in the `assets/images/` directory.

## Generated Content

Several paths in this repository are automated outputs generated by scheduled or upstream workflows - do not edit them by hand, because manual changes will be overwritten:

- **Integrations (`assets/images/integration/`, `integrations/data.js`)**: Published from the Meshery integrations spreadsheet via `meshery-extensions/integrations-workflow` and updated nightly by `meshery/meshery`.
- **Model pages (`collections/_models/<name>/<name>.md` and icons)**: Rewritten nightly for published models; update the upstream spreadsheet or model registry instead (new custom models follow the [model contribution guide](https://github.com/meshery/meshery/blob/master/docs/content/en/project/contributing/models/contributing-models-quick-start.md)).
- **Catalog (`collections/_catalog/`, `catalog/`, excluding `catalog/artifacthub-repo.yml` and `catalog/index.html`)**: Managed by [.github/workflows/update-catalog.yml](.github/workflows/update-catalog.yml) and [.github/workflows/delete-catalog.yml](.github/workflows/delete-catalog.yml) (`catalog/artifacthub-repo.yml` stores Artifact Hub repository ownership metadata and is preserved by the workflow).
- **Community data (`_data/leaderboard.json`, `_data/discuss/*.json`)**: Fetched automatically by [.github/workflows/update-leaderboard.yml](.github/workflows/update-leaderboard.yml) and [.github/workflows/discussions-data-files-update.yml](.github/workflows/discussions-data-files-update.yml).

See [VISION.md](VISION.md#generated-content-stays-generated) and [AGENTS.md](AGENTS.md#generated-content) for full details on source-of-truth boundaries.

For local setup, serving, and linting commands, see [README.md](README.md#contributing-to-the-mesheryio-website). For broader Meshery ecosystem contribution guides, see https://docs.meshery.io/project/contributing.
