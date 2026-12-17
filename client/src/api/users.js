import { request } from './client.js';

export const fetchMyProfile = () => request('/users/me');

export const updateMyProfile = (profile, csrfToken) => request('/users/me', {
  method: 'PATCH',
  csrfToken,
  body: JSON.stringify(profile),
});

export const changeMyPassword = (values, csrfToken) => request('/users/me/password', {
  method: 'POST',
  csrfToken,
  body: JSON.stringify(values),
});
export const requestEmailChange = (values, csrfToken) => request('/users/me/email', {
  method: 'POST',
  csrfToken,
  body: JSON.stringify(values),
});

/**
 * Deletes the authenticated user's account. Accepts a password string for local
 * accounts or an object `{ confirmEmail }` / `{ password }` for OAuth-only users.
 */
export const deleteMyAccount = (confirmation, csrfToken) => {
  const payload = typeof confirmation === 'string'
    ? { password: confirmation }
    : (confirmation ?? {});
  return request('/users/me', {
    method: 'DELETE',
    csrfToken,
    body: JSON.stringify(payload),
  });
};
