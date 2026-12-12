/**
 * Shared, presentational form feedback (WAY-178). No hooks, so it is safe to
 * render from a Server or Client Component and from `renderToStaticMarkup`.
 *
 * Meaning never rests on colour alone: the alert carries a "⚠" icon and an
 * "Error:" label, and field errors are plain text linked to their field with
 * `aria-describedby`. Colours live in `app/globals.css` (`.form-alert`,
 * `.field-error`), with light and dark pairs that both meet 4.5:1.
 */

/**
 * Form-level error. The `role="alert"` wrapper is ALWAYS rendered: a live
 * region that is mounted together with its text is not reliably announced,
 * whereas filling in one that is already mounted is.
 */
export function FormAlert({ message }: { message: string | null | undefined }) {
  return (
    <div role="alert" className="form-alert-region">
      {message ? (
        <p className="form-alert">
          <span aria-hidden="true">⚠</span> <strong>Error:</strong> {message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Error text for one field. Its `id` is the target of the field's
 * `aria-describedby`, so screen readers read it out together with the field.
 * Renders nothing when there is no message.
 */
export function FieldError({ id, message }: { id: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p id={id} className="field-error">
      {message}
    </p>
  );
}
