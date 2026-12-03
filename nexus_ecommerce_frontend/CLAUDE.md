# Project Rules & Guidelines (React + TypeScript + Vite)

You are an expert Frontend Engineer working on this React + TypeScript + Vite repository. Follow every rule below strictly as hard constraints to ensure the codebase remains clean, modular, and extremely readable for developers reviewing or auditing code.

---

## 1. Security, Environment & Search Hygiene (CRITICAL)

- **Zero-Access Secret Policy**: NEVER read, inspect, `cat`, `grep`, or print `.env`, `.env.*`, or any credential/secret files.
- **Env Reference Only**: All environment variables and keys (`VITE_*` variables, API URLs, third-party keys) are managed manually by the developer. When debugging environment variables, ONLY inspect `.env.example` and ask the user to verify values manually.
- **Scoped Code Search**: When searching or grepping the codebase, ALWAYS exclude `.env*`, `package.json`, `package-lock.json`, `*.md`, `dist/`, `node_modules/`, and backend (`BE/`) directories. Restrict frontend searches to `src/**/*.ts` and `src/**/*.tsx` (only inspect `package.json` directly when verifying installed libraries or formatting scripts).

---

## 2. Requirements & Planning Workflow (`task/` Directory) (CRITICAL)

- **SRS as Single Source of Truth**: Always refer back to `srs-nexus-ecommerce-auction-v1.md` whenever requirements, business logic, or project structure are unclear. Never make assumptions if the SRS specifies them.
- **Task Folder Initialization**:
  - Whenever planning a feature, task, or refactoring, first check if the `task/` directory exists at the project root.
  - If `task/` does **not** exist, create it. If `task/` **already exists**, reuse the existing directory (do NOT recreate or overwrite unrelated files).
- **Mandatory `plan.md` and `todo.md` Maintenance**:
  - Inside `task/`, always create or update two files during the planning phase:
    1. `task/plan.md`: Detailed architectural plan, affected files (`src/types/`, `src/api/`, `src/pages/`, `src/components/`, etc.), library choices, and implementation strategy aligned with the SRS.
    2. `task/todo.md`: Step-by-step actionable checklist (`- [ ]` / `- [x]`) broken down into atomic tasks.
- **Approval-Driven Execution**:
  - Present the generated plan (`task/plan.md` and `task/todo.md`) to the user and wait for explicit approval before writing implementation code.
  - Once approved by the user, strictly execute the implementation following `task/plan.md` and `task/todo.md` as the primary execution blueprint, and mark completed items (`- [x]`) in `task/todo.md` as you progress.

---

## 3. Directory Structure (`src/`) & File Size Limits

- **Strict Line Limit (200–300 Lines Max for Readability)**:
  - Target **<= 200 lines** per file; **300 lines** is the absolute hard ceiling. This ensures developers can easily trace code logic and component flows.
  - Never combine TypeScript interfaces/types, API functions, and UI rendering in the same file.
  - Before finishing any edit, check the file's line count. If a file exceeds 250 lines, immediately extract types into `src/types/`, API calls into `src/api/`, custom hooks into `src/hooks/`, or sub-components into `src/components/`.
- **Strict Folder Responsibilities**:
  - `src/api/`: ONLY `axiosConfig.ts` and domain-specific API modules (`*Api.ts`, e.g., `userApi.ts`, `authApi.ts`). **NO UI logic, state, or inline type declarations.**
  - `src/types/`: ONLY TypeScript `type` and `interface` definitions (`*Type.ts`, e.g., `userType.ts`). Export types here and import them into `src/api/` and `src/pages/`.
  - `src/pages/`: Main route views. Trigger API calls inside `useEffect` (for side effects/initial fetch) or event handlers, and manage view orchestration.
  - `src/components/`: Reusable UI components. Place `shadcn/ui` primitives in `src/components/ui/`.
  - `src/store/`: Global state management ONLY (Redux / Zustand slices and store configuration).
  - `src/services/` & `src/utils/`: Pure business logic helpers and shared utilities, split by domain (e.g., `userService.ts`) to stay under the line limit.
  - `src/hooks/`: Custom React hooks ONLY. File and function names **MUST** start with `use` (e.g., `useAuth.ts`, `useDebounce.ts`).

---

## 4. Axios, API Architecture & Promise Flow (STRICT)

### 4.1 Centralized Axios Instance (`src/api/axiosConfig.ts`)

- Configure `baseURL` exclusively via Vite environment variables (`import.meta.env.VITE_API_URL`, e.g., `http://localhost:3001/api/v1`).
- Configure **Request & Response Interceptors** inside `axiosConfig.ts` to automatically attach the `Bearer Token` header and centralize common response/error handling.
- Export `axiosConfig` as the single HTTP client for the entire app.
- **FORBIDDEN**: Never import raw `axios` in feature files, never repeat `IDENTITY_API_URL` or `/api/v1` prefixes in endpoint strings, and never manually attach `Authorization` headers in individual API functions.

```ts
// src/api/axiosConfig.ts
import axios from "axios";

const axiosConfig = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

axiosConfig.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("accessToken");
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

export default axiosConfig;
```

### 4.2 Domain API Modules (`src/api/*Api.ts`)

- Import request payload and response types from `src/types/*Type.ts`.
- Use short relative endpoint paths (e.g., `'/me'`, `'/me/address'`) and return the Axios promise directly.

```ts
// src/types/userType.ts
export interface UpdateUserPayload {
  fullName: string;
  phone?: string;
}

// src/api/userApi.ts
import axiosConfig from "./axiosConfig";
import { UpdateUserPayload } from "../types/userType";

export const getUser = () => {
  return axiosConfig.get("/me");
};

export const updateUser = (payload: UpdateUserPayload) => {
  return axiosConfig.put("/me", payload);
};
```

### 4.3 Consuming APIs in `src/pages/` or `src/hooks/`

- **Explicit Payload Construction**: Always define an explicit `const payload = { ... }` object before calling mutation APIs (`POST`, `PUT`, `PATCH`).
- **Use `useEffect` for Side-Effect Fetches**: Wrap initial data fetching inside `useEffect`.
- **Mandatory `.then()` and `.catch()` Chain**:
  - Always handle API promises using `.then((res) => { ... }).catch((err) => { ... })`.
  - Do NOT use `async/await` with `try/catch` for component-level API calls unless explicitly instructed.
  - **Notification Rule**: Trigger success notifications (`notify`) **strictly inside `.then()`** (when HTTP status is `200`). Trigger error handling/notifications **strictly inside `.catch()`** (when HTTP status is not `200`).

```tsx
const payload: UpdateUserPayload = {
  fullName: formValues.fullName,
  phone: formValues.phone,
};

updateUser(payload)
  .then((res) => {
    notify.success("Cập nhật thông tin thành công!");
  })
  .catch((err) => {
    notify.error("Không thể cập nhật thông tin. Vui lòng thử lại sau.");
  });
```

---

## 5. Library-First Policy & Dependency Management (CRITICAL)

- **Leverage Libraries Over Custom Code ("No Reinventing the Wheel")**:
  - Always prioritize using established libraries and existing project packages to build features (e.g., `shadcn/ui` / Radix primitives, `lucide-react` for icons, form/validation libraries, date utilities, toast libraries, etc.).
  - **STRICTLY FORBIDDEN**: Never write raw/custom implementations from scratch ("code chay")—such as custom modals, dropdowns, tooltips, complex form validators, date formatters, or carousels—when a suitable library or `shadcn/ui` component exists for the task.
- **Missing Library Protocol (Stop & Request Installation)**:
  - Before using an external library or UI primitive, verify whether it is already installed in `package.json` or present in `src/components/ui/`.
  - If a suitable library is **NOT yet installed** in the project:
    1. **DO NOT** write a custom workaround from scratch.
    2. **DO NOT** silently install the package without permission.
    3. **STOP** execution immediately, inform the user which library/component is required, provide the exact installation command (e.g., `npm install <package-name>` or `npx shadcn@latest add <component>`), and ask the user to install it and retry.

---

## 6. Frontend UI, Styling & UX Writing Rules

- **Tailwind Semantic Tokens Only**:
  - **NEVER** use arbitrary hex values in `className` (e.g., forbidden: `text-[#4338CA]`, `bg-[#334155]`).
  - Always register semantic color tokens in `tailwind.config.js` under `theme.extend.colors` (e.g., `library: '#4338CA'`) and apply utility classes (`text-library`, `bg-library`, `hover:text-library`).
- **Component Standards (`shadcn/ui`)**:
  - Always prefer reusable components from `src/components/ui` (especially `Button`) over raw HTML elements.
  - When refactoring raw elements to `shadcn/ui`, strictly preserve all event handlers, `type`, `disabled`, loading states, and `aria-*` accessibility attributes.
  - **NEVER** install Ant Design, MUI, or other competing UI component frameworks unless explicitly requested by the user.
- **End-User UX Copy**:
  - **NEVER** expose technical jargon, developer notes, or system terms on the UI (`backend`, `API`, `database`, `endpoint`, `TODO`, `500`, `payload`).
  - Write all user-facing messages, empty states, and disabled notices in natural, user-friendly language (e.g., _"Tính năng đang được phát triển và sẽ sớm ra mắt"_ instead of _"Sẽ bổ sung khi backend có API"_).
  - Keep technical notes strictly in code comments (`// TODO: ...`).

---

## 7. Code Formatting & Pre-Completion Checklist (STRICT)

- **One Statement Per Line**: Never place multiple variable declarations, state updates, or statements on a single line.
- **Multi-Line Readability**: Break chained calls (`.then()` / `.catch()`), `if/else` blocks, long function parameters, JSX props, and long Tailwind `className` strings across multiple indented lines to eliminate horizontal scrolling.
- **Formatter Execution**: Before completing any task, inspect `package.json` for formatting scripts and run the project formatter (e.g., `npx prettier --write <modified-files>`). Never claim formatting succeeded without actually executing the command.
- **Agent Self-Verification Checklist (Run before final response)**:
  1. Did I touch or read any `.env` file? (Must be NO)
  2. Are all modified/created files under 200–300 lines?
  3. Are types in `src/types/*Type.ts` and API calls in `src/api/*Api.ts` using `axiosConfig`?
  4. Are API calls using `const payload = {...}` and `.then().catch()` with `notify` inside `.then()`?
  5. Did I leverage existing/appropriate libraries instead of coding from scratch ("code chay"), or stop and ask the user to install missing libraries? (Must be YES)
  6. Are there any hardcoded hex colors (`#[0-9a-fA-F]`) or technical terms in UI text? (Must be NO)
