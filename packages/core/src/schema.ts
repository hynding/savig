// @savig/core/schema — JSON Schemas + pointed checks (roadmap 15 slice 4). A separate entry so the
// editor bundle (which imports @savig/core for templates) never pulls in the validator.
export { checkShortDoc, checkProjectJson, formatSchemaIssues, readablePath, shortDocSchema, projectSchema, type SchemaIssue } from './schemaCheck';
