/* eslint-disable */ 
// This line disables ESLint rules for this file.
// ESLint is a tool that checks for errors and enforces code style,
// but we disable it here because this file is auto-generated.


// -------------------------
// Metadata / Documentation
// -------------------------

/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */
// This comment block explains that the file is generated automatically
// by Convex, and developers shouldn't manually edit it. To update it,
// you use the command `npx convex dev`.


// -------------------------
// Importing Type Definitions
// -------------------------

import type {
  ApiFromModules,   // Used to create a full API object from module files (like http, plans, users)
  FilterApi,        // Helps filter the API into public and internal parts
  FunctionReference // Represents a reference to a Convex function
} from "convex/server";

// These are **type-only imports**. They help TypeScript understand the shapes
// and behaviors of things in our app, but they do NOT add any actual code to the final build.


// -------------------------
// Importing Module APIs
// -------------------------

import type * as coach from "../coach.js"; // Imports all functions from the coach module
import type * as http from "../http.js";   // Imports all functions from the http module
import type * as plans from "../plans.js"; // Imports all functions from the plans module
import type * as users from "../users.js"; // Imports all functions from the users module

// These represent the backend logic your app has defined for different areas,
// like HTTP endpoints, user logic, and plan-related logic.


// -------------------------
// Full API Declaration
// -------------------------

/**
 * A utility for referencing Convex functions in your app's API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
// This comment tells developers how to use the `api` object to reference their backend functions.
// Example: api.users.createUser — refers to a function in `users.js`.

declare const fullApi: ApiFromModules<{
  coach: typeof coach;   // The full set of exported functions from coach.js
  http: typeof http;     // The full set of exported functions from http.js
  plans: typeof plans;   // The full set of exported functions from plans.js
  users: typeof users;   // The full set of exported functions from users.js
}>;

// Here we're declaring a constant called `fullApi` that includes all the functions
// from http, plans, and users. It's not actual code (just a type declaration).


// -------------------------
// Public API Export
// -------------------------

export declare const api: FilterApi<
  typeof fullApi,                       // Take all the modules/functions
  FunctionReference<any, "public">     // Keep only the "public" functions that can be used on the client
>;

// `api` now contains only the "public" functions in your app — the ones that are safe
// to call from your frontend code.


// -------------------------
// Internal API Export
// -------------------------

export declare const internal: FilterApi<
  typeof fullApi,                        // Take all the modules/functions
  FunctionReference<any, "internal">    // Keep only the "internal" functions that are server-only
>;

// `internal` contains only the backend "internal" functions that can't be called from the client.
// These are meant for server-side logic and are kept private for security reasons.
