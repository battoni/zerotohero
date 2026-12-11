# Vue 3 from zero to senior
> Go from components to architecture with Vue 3.
emoji: 🟩 | color: sun | visibility: public

## Components
- [x] Template syntax and directives #study @2026-04-06
  Learn how the template maps to the DOM: interpolation, `v-bind`, `v-on`, `v-if` and `v-for`.

  Read the guide **once end to end**, then come back to the parts that felt fuzzy.
  > [docs, free] Vue guide: template syntax — https://vuejs.org/guide/essentials/template-syntax.html
  > [video, freemium] Vue Mastery courses — https://www.vuemastery.com/courses/
  practice: Rebuild a static product card with every directive at least once.
  done when: You can explain the difference between v-if and v-show without looking it up.
- [x] Props, emits and slots #study @2026-04-20
  > [docs, free] Components in depth — https://vuejs.org/guide/components/props.html
  practice: Split the product card into three components that talk through props and events.
- [x] Build a component library page #project @2026-05-11
## State
- [x] Composition API deep dive #study @2026-06-01
- [x] Pinia store with tests #project @2026-07-13
- [ ] Composables that return refs #study
  A composable is a function that uses Vue's reactivity and returns state. Good ones:
  - take refs or getters as input (`toValue` them inside);
  - return plain refs, never a reactive object you have to destructure;
  - clean up what they start in `onScopeDispose`.

  See how VueUse does it before writing your own.
  > [docs, free] Composables — https://vuejs.org/guide/reusability/composables.html
  > [repo, free] VueUse source — https://github.com/vueuse/vueuse
  > [book, free] Patterns.dev — https://www.patterns.dev/
  practice: Write useFetch and useLocalStorage with tests for each.
  done when: Both composables pass their tests and work in two different components.
## Architecture
- [ ] Routing and lazy loading #study
- [ ] Testing with Vitest and Playwright #practice
  > [docs, free] Vitest guide — https://vitest.dev/guide/
  > [docs, free] Playwright docs — https://playwright.dev/docs/intro
  > [course, paid] Testing Vue.js applications — https://testingjavascript.com/
  practice: Cover the component library page with unit tests and one end-to-end journey.
  done when: CI runs both suites green on every push.
- [ ] Performance profiling #study
- [ ] Senior certification #certification
  > [certification, paid] Certificates.dev: Senior Vue.js Developer — https://certificates.dev/vuejs
  done when: The exam is booked.
