import {
  BadRequestException,
  StandardSchemaValidationPipe,
  type StandardSchemaValidationPipeOptions,
} from '@nestjs/common';

/** One validation issue, as the pipe hands it over (Standard Schema shape). */
type Issue = Parameters<
  NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>
>[0][number];

/** Body of a 400 from schema validation. */
export interface ValidationErrorBody {
  statusCode: 400;
  error: 'Bad Request';
  /** Plain sentences, first one is the one to show. No field paths in them. */
  message: string[];
  /** The first message for each field, keyed by its dotted path (e.g. `email`). */
  fields: Record<string, string>;
}

function pathOf(issue: Issue): string {
  return (issue.path ?? [])
    .map((segment) =>
      typeof segment === 'object' ? String(segment.key) : String(segment),
    )
    .join('.');
}

/**
 * Builds the 400 for failed validation. Messages stay readable on their own
 * (the app shows the first one as is), and `fields` lets a form put each
 * message under its field.
 */
export function toValidationError(
  issues: readonly Issue[],
): BadRequestException {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const path = pathOf(issue);
    if (path && !(path in fields)) fields[path] = issue.message;
  }
  const body: ValidationErrorBody = {
    statusCode: 400,
    error: 'Bad Request',
    message: issues.map((issue) => issue.message),
    fields,
  };
  return new BadRequestException(body);
}

/**
 * The global pipe: validates every parameter that declares a Zod `schema`
 * (`@Body({ schema })`, `@Query`, `@Param`) and passes on the parsed value,
 * so trims and lowercasing in the schema reach the handler.
 */
export function createValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    exceptionFactory: toValidationError,
  });
}
