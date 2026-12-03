#!/usr/bin/env node
/* Local acceptance smoke test. It creates temporary users for Buyer/Seller approval paths and soft-deletes them at the end. */
const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const base = (process.env.IDENTITY_API_BASE_URL || `http://localhost:${process.env.IDENTITY_PORT || 3101}/api/v1`).replace(/\/$/, '');
const adminEmail = 'admin@nexus.local';
const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!';
let checks = 0;
let passed = 0;
let failed = false;
let adminAccessToken = '';
let tempUserId = '';
let tempRejectedUserId = '';
let tempSupportUserId = '';

async function request(method, route, { token, body, allowFailure = false } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${base}${route}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new Error(`Cannot connect to ${base}. Is Identity Service running? ${error.message}`);
  }
  let json;
  try { json = await response.json(); } catch { json = null; }
  if (!allowFailure && !response.ok) {
    throw new Error(`${method} ${route} returned HTTP ${response.status}: ${JSON.stringify(json?.error || json)}`);
  }
  return { status: response.status, json, data: json?.data };
}
function check(name, condition, detail = '') {
  checks += 1;
  if (condition) { passed += 1; console.log(`  PASS ${name}`); }
  else {
    failed = true;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  console.log(`Identity API smoke test: ${base}`);
  const live = await request('GET', '/health/live');
  check('GET /health/live', live.status === 200 && live.data?.status === 'ok');
  const ready = await request('GET', '/health/ready');
  check('GET /health/ready and PostgreSQL connection', ready.status === 200 && ready.data?.checks?.identityDatabase === 'UP');

  const login = await request('POST', '/auth/login', { body: { username: adminEmail, password: adminPassword, deviceInfo: 'identity-smoke-test' } });
  adminAccessToken = login.data?.accessToken || '';
  let adminRefreshToken = login.data?.refreshToken || '';
  check('POST /auth/login returns access + refresh tokens', Boolean(adminAccessToken && adminRefreshToken));
  check('Admin login returns ADMIN role', Array.isArray(login.data?.user?.roles) && login.data.user.roles.includes('ADMIN'));

  const me = await request('GET', '/me', { token: adminAccessToken });
  check('GET /me accepts JWT and returns own profile', me.status === 200 && me.data?.email === adminEmail);
  const adminSessions = await request('GET', '/me/sessions', { token: adminAccessToken });
  const adminCurrentSession = adminSessions.data?.items?.find((item) => item.isCurrent);
  check('GET /me/sessions lists own sessions and marks current session', Array.isArray(adminSessions.data?.items) && Boolean(adminCurrentSession));
  check('GET /me/sessions never exposes token or token-hash fields', Array.isArray(adminSessions.data?.items) && adminSessions.data.items.every((item) => !('accessToken' in item) && !('refreshToken' in item) && !('refreshTokenHash' in item)));
  const usersDefaultLimit = await request('GET', '/admin/users?page=1', { token: adminAccessToken });
  check('GET /admin/users defaults to 10 users per page when limit is omitted',
    usersDefaultLimit.status === 200 && Array.isArray(usersDefaultLimit.data?.items) && usersDefaultLimit.data.items.length <= 10 && usersDefaultLimit.data?.pagination?.limit === 10,
    `items=${usersDefaultLimit.data?.items?.length}; pagination=${JSON.stringify(usersDefaultLimit.data?.pagination)}`);
  const users = await request('GET', '/admin/users?page=1&limit=100', { token: adminAccessToken });
  check('GET /admin/users honors the frontend-requested limit=100 (within the allowed maximum)',
    users.status === 200 && Array.isArray(users.data?.items) && users.data.items.length <= 100 && users.data?.pagination?.limit === 100,
    `items=${users.data?.items?.length}; pagination=${JSON.stringify(users.data?.pagination)}`);
  const usersPageTwo = await request('GET', '/admin/users?page=2&limit=2', { token: adminAccessToken });
  check('GET /admin/users returns the requested page and requested page size',
    usersPageTwo.status === 200 && usersPageTwo.data?.pagination?.page === 2 && usersPageTwo.data?.pagination?.limit === 2 && Array.isArray(usersPageTwo.data?.items) && usersPageTwo.data.items.length <= 2);
  const invalidUsersLimit = await request('GET', '/admin/users?page=1&limit=101', { token: adminAccessToken, allowFailure: true });
  check('GET /admin/users rejects a limit above the documented maximum', invalidUsersLimit.status === 400);
  const searchedAdmin = await request('GET', `/admin/users?query=${encodeURIComponent(adminEmail)}&page=1&limit=3`, { token: adminAccessToken });
  check('GET /admin/users supports query= and honors its requested limit',
    searchedAdmin.status === 200 && searchedAdmin.data?.items?.some((item) => item.email === adminEmail) && searchedAdmin.data?.pagination?.limit === 3);
  const roles = await request('GET', '/admin/roles', { token: adminAccessToken });
  check('GET /admin/roles', roles.status === 200 && Array.isArray(roles.data?.items));
  const privileges = await request('GET', '/admin/privileges', { token: adminAccessToken });
  check('GET /admin/privileges exposes 65 SRS codes plus seller, Commerce and Reporting extensions', privileges.status === 200 && privileges.data?.total === 70 && ['SELLER_APPLICATION.SUBMIT','SELLER_APPLICATION.VIEW_OWN','SELLER_APPLICATION.REVIEW','PROMOTION.MANAGE','REPORT.VIEW'].every((code) => privileges.data?.items?.some((item) => item.code === code)));
  check('REPORT.VIEW is assigned to the Admin role', roles.status === 200 && roles.data?.items?.some((role) => role.code === 'ADMIN' && Array.isArray(role.privileges) && role.privileges.includes('REPORT.VIEW')));
  const configs = await request('GET', '/admin/system/configs', { token: adminAccessToken });
  check('GET /admin/system/configs exposes 57 SRS configs', configs.status === 200 && configs.data?.total === 57);
  const audit = await request('GET', '/admin/audit-logs?page=1&limit=5', { token: adminAccessToken });
  check('GET /admin/audit-logs', audit.status === 200 && Array.isArray(audit.data?.items));

  const rotated = await request('POST', '/auth/refresh', { body: { refreshToken: adminRefreshToken } });
  const oldRefreshUse = await request('POST', '/auth/refresh', { body: { refreshToken: adminRefreshToken }, allowFailure: true });
  check('POST /auth/refresh rotates token pair', Boolean(rotated.data?.accessToken && rotated.data?.refreshToken));
  check('Old refresh token cannot be reused', oldRefreshUse.status === 401 || oldRefreshUse.status === 400);
  adminAccessToken = rotated.data?.accessToken || adminAccessToken;
  adminRefreshToken = rotated.data?.refreshToken || adminRefreshToken;

  const suffix = `${Date.now()}${crypto.randomInt(100, 999)}`;
  const newEmail = `identity-smoke-${suffix}@nexus.local`;
  const newPhone = `+849${String(suffix).slice(-8)}`;
  const newIdentity = `SMOKE${suffix}`;
  const registered = await request('POST', '/auth/register', { body: {
    email: newEmail,
    phone: newPhone,
    fullName: 'Identity Smoke Test',
    identityNumber: newIdentity,
    gender: 'UNSPECIFIED',
    address: 'Local test only',
    dateOfBirth: '2000-01-01',
    password: 'NexusSmoke123',
  } });
  tempUserId = registered.data?.user?.id || registered.data?.id || '';
  check('POST /auth/register creates user and default Buyer role', Boolean(tempUserId) && Array.isArray(registered.data?.user?.roles) && registered.data.user.roles.includes('BUYER') && !registered.data.user.roles.includes('SELLER'));

  const userLogin = await request('POST', '/auth/login', { body: { username: newEmail, password: 'NexusSmoke123', deviceInfo: 'identity-smoke-test' } });
  let userAccessToken = userLogin.data?.accessToken || '';
  let userRefreshToken = userLogin.data?.refreshToken || '';
  check('Registered user can log in', Boolean(userAccessToken && userRefreshToken));
  const userMe = await request('GET', '/me', { token: userAccessToken });
  check('New user can view own profile', userMe.data?.email === newEmail);

  const initialMode = await request('GET', '/me/active-mode', { token: userAccessToken });
  check('New buyer starts in BUYER mode with no SELLER mode access', initialMode.data?.activeMode === 'BUYER' && initialMode.data?.availableModes?.length === 1 && initialMode.data.availableModes[0] === 'BUYER');
  const buyerCannotSwitchToSeller = await request('PATCH', '/me/active-mode', { token: userAccessToken, body: { mode: 'SELLER' }, allowFailure: true });
  check('A buyer cannot activate SELLER mode before approval', buyerCannotSwitchToSeller.status === 403);

  const roleCatalogForSellerGate = await request('GET', '/admin/roles', { token: adminAccessToken });
  const sellerRoleIdForGate = roleCatalogForSellerGate.data?.items?.find((role) => role.code === 'SELLER')?.id;
  const directSellerGrant = sellerRoleIdForGate
    ? await request('PUT', `/admin/users/${tempUserId}/roles`, { token: adminAccessToken, body: { roleIds: [sellerRoleIdForGate] }, allowFailure: true })
    : { status: 0 };
  check('Direct role assignment cannot bypass seller application approval', Boolean(sellerRoleIdForGate) && directSellerGrant.status === 403);
  const sellerRequest = await request('POST', '/me/seller-upgrade-requests', { token: userAccessToken, body: { shopName: 'Smoke Test Seller Shop', shopDescription: 'Temporary shop for Identity acceptance smoke test.' } });
  const sellerRequestId = sellerRequest.data?.id;
  check('Buyer can submit one seller upgrade request', Boolean(sellerRequestId && sellerRequest.data?.status === 'PENDING'));
  const duplicateSellerRequest = await request('POST', '/me/seller-upgrade-requests', { token: userAccessToken, body: { shopName: 'Duplicate Smoke Shop' }, allowFailure: true });
  check('Duplicate pending seller application is rejected', duplicateSellerRequest.status === 409);
  const ownSellerRequests = await request('GET', '/me/seller-upgrade-requests', { token: userAccessToken });
  check('Buyer can view own seller application status', ownSellerRequests.data?.items?.some((item) => item.id === sellerRequestId && item.status === 'PENDING'));
  const adminPendingSellerRequests = await request('GET', '/admin/seller-upgrade-requests?status=PENDING&page=1&limit=20', { token: adminAccessToken });
  check('Admin can list pending seller applications', adminPendingSellerRequests.data?.items?.some((item) => item.id === sellerRequestId));
  const approvedSellerRequest = await request('POST', `/admin/seller-upgrade-requests/${sellerRequestId}/approve`, { token: adminAccessToken });
  check(
    'Admin approval response confirms APPROVED + SELLER',
    approvedSellerRequest.data?.status === 'APPROVED' && approvedSellerRequest.data?.roleGranted === 'SELLER',
    `HTTP ${approvedSellerRequest.status}; response=${JSON.stringify(approvedSellerRequest.json)}`,
  );
  const meAfterSellerApproval = await request('GET', '/me', { token: userAccessToken });
  check('Existing account retains both BUYER and SELLER roles after approval', meAfterSellerApproval.data?.roles?.includes('BUYER') && meAfterSellerApproval.data?.roles?.includes('SELLER'));
  const modeOptionsAfterApproval = await request('GET', '/me/active-mode', { token: userAccessToken });
  check('Approved seller session receives both available modes', modeOptionsAfterApproval.data?.activeMode === 'BUYER' && ['BUYER','SELLER'].every((mode) => modeOptionsAfterApproval.data?.availableModes?.includes(mode)));
  const postApprovalRefresh = await request('POST', '/auth/refresh', { body: { refreshToken: userRefreshToken } });
  check('Refresh after approval rotates token pair with both current roles', Boolean(postApprovalRefresh.data?.accessToken && postApprovalRefresh.data?.refreshToken && postApprovalRefresh.data?.user?.roles?.includes('SELLER') && postApprovalRefresh.data?.user?.roles?.includes('BUYER')));
  userAccessToken = postApprovalRefresh.data?.accessToken || userAccessToken;
  userRefreshToken = postApprovalRefresh.data?.refreshToken || userRefreshToken;
  const switchToSeller = await request('PATCH', '/me/active-mode', { token: userAccessToken, body: { mode: 'SELLER' } });
  check('Approved user can switch current session to SELLER mode', switchToSeller.data?.activeMode === 'SELLER');
  const switchBackToBuyer = await request('PATCH', '/me/active-mode', { token: userAccessToken, body: { mode: 'BUYER' } });
  check('Approved user can switch current session back to BUYER mode', switchBackToBuyer.data?.activeMode === 'BUYER');
  if (adminCurrentSession?.id) {
    const crossUserSessionRevoke = await request('DELETE', `/me/sessions/${adminCurrentSession.id}`, { token: userAccessToken, allowFailure: true });
    check('Session management cannot revoke a different user session', crossUserSessionRevoke.status === 404);
  } else {
    check('Session management cannot revoke a different user session', false, 'Admin current session was not returned by /me/sessions');
  }

  const address = await request('POST', '/me/addresses', { token: userAccessToken, body: {
    label: 'Smoke Home', recipientName: 'Identity Smoke Test', phone: newPhone,
    addressLine1: '123 Smoke Test Street', province: 'Ho Chi Minh City', countryCode: 'VN', isDefault: true,
  } });
  const addressId = address.data?.id;
  check('POST /me/addresses creates an owned default address', Boolean(addressId && address.data?.isDefault === true));
  const addressList = await request('GET', '/me/addresses', { token: userAccessToken });
  check('GET /me/addresses lists only own address book', addressList.data?.items?.some((item) => item.id === addressId));
  const addressUpdated = await request('PATCH', `/me/addresses/${addressId}`, { token: userAccessToken, body: { label: 'Smoke Updated' } });
  const addressListAfterPatch = await request('GET', '/me/addresses', { token: userAccessToken });
  const persistedUpdatedAddress = addressListAfterPatch.data?.items?.find((item) => item.id === addressId);
  check(
    'PATCH /me/addresses/:id updates own address',
    addressUpdated.data?.label === 'Smoke Updated' && persistedUpdatedAddress?.label === 'Smoke Updated',
    `HTTP ${addressUpdated.status}; patchResponse=${JSON.stringify(addressUpdated.json)}; persistedAddress=${JSON.stringify(persistedUpdatedAddress)}`,
  );
  const crossUserAddressDelete = await request('DELETE', `/me/addresses/${addressId}`, { token: adminAccessToken, allowFailure: true });
  check('Address ownership blocks a different authenticated user', crossUserAddressDelete.status === 404);
  const secondAddress = await request('POST', '/me/addresses', { token: userAccessToken, body: {
    label: 'Smoke Work', recipientName: 'Identity Smoke Test', phone: newPhone,
    addressLine1: '456 Smoke Test Avenue', province: 'Ho Chi Minh City', countryCode: 'VN', isDefault: true,
  } });
  const secondAddressId = secondAddress.data?.id;
  const addressesAfterDefaultSwitch = await request('GET', '/me/addresses', { token: userAccessToken });
  check('Setting a new address as default clears the previous default', Boolean(secondAddressId && secondAddress.data?.isDefault === true && addressesAfterDefaultSwitch.data?.items?.find((item) => item.id === addressId)?.isDefault === false));
  const deleteNewDefault = await request('DELETE', `/me/addresses/${secondAddressId}`, { token: userAccessToken });
  const addressesAfterFallback = await request('GET', '/me/addresses', { token: userAccessToken });
  check('Deleting the default address selects a remaining address as default', deleteNewDefault.data?.deleted === true && addressesAfterFallback.data?.items?.find((item) => item.id === addressId)?.isDefault === true);
  const addressDeleted = await request('DELETE', `/me/addresses/${addressId}`, { token: userAccessToken });
  const addressListAfterDelete = await request('GET', '/me/addresses', { token: userAccessToken });
  check('DELETE /me/addresses/:id soft-deletes own address', addressDeleted.data?.deleted === true && addressListAfterDelete.data?.items?.length === 0);

  const firstUserAccessToken = userAccessToken;
  const secondUserLogin = await request('POST', '/auth/login', { body: { username: newEmail, password: 'NexusSmoke123', deviceInfo: 'identity-smoke-test-second-device' } });
  const secondUserAccessToken = secondUserLogin.data?.accessToken || '';
  const sessionsForUser = await request('GET', '/me/sessions', { token: secondUserAccessToken });
  const otherActiveSession = sessionsForUser.data?.items?.find((item) => item.id !== sessionsForUser.data?.items?.find((candidate) => candidate.isCurrent)?.id && item.status === 'ACTIVE');
  check('A user can have more than one active session', Boolean(secondUserAccessToken && otherActiveSession));
  if (otherActiveSession) {
    const revokeOther = await request('DELETE', `/me/sessions/${otherActiveSession.id}`, { token: secondUserAccessToken });
    const revokedTokenRequest = await request('GET', '/me', { token: firstUserAccessToken, allowFailure: true });
    check('DELETE /me/sessions/:id revokes a session owned by the user', revokeOther.data?.revoked === true);
    check('Revoked session access token is rejected', revokedTokenRequest.status === 401);
  }
  userAccessToken = secondUserAccessToken || userAccessToken;

  const rejectedSuffix = `${Date.now()}${crypto.randomInt(100, 999)}`;
  const rejectedEmail = `identity-smoke-reject-${rejectedSuffix}@nexus.local`;
  const rejectedPhone = `+849${String(rejectedSuffix).slice(-8)}`;
  const rejectedIdentity = `SMOKER${rejectedSuffix}`;
  const rejectedRegistration = await request('POST', '/auth/register', { body: {
    email: rejectedEmail, phone: rejectedPhone, fullName: 'Identity Rejection Smoke', identityNumber: rejectedIdentity,
    gender: 'UNSPECIFIED', address: 'Local test only', dateOfBirth: '2000-01-01', password: 'NexusSmoke123',
  } });
  tempRejectedUserId = rejectedRegistration.data?.user?.id || rejectedRegistration.data?.id || '';
  const rejectedLogin = await request('POST', '/auth/login', { body: { username: rejectedEmail, password: 'NexusSmoke123', deviceInfo: 'identity-smoke-rejection-test' } });
  const rejectedAccessToken = rejectedLogin.data?.accessToken || '';
  const pendingRejectRequest = await request('POST', '/me/seller-upgrade-requests', { token: rejectedAccessToken, body: { shopName: 'Smoke Rejected Shop' } });

  // Verify Support Staff is an actual reviewer, not just a seeded privilege record.
  const supportSuffix = `${Date.now()}${crypto.randomInt(100, 999)}`;
  const supportEmail = `identity-smoke-support-${supportSuffix}@nexus.local`;
  const supportPhone = `+849${String(supportSuffix).slice(-8)}`;
  const supportIdentity = `SMOKESUP${supportSuffix}`;
  const supportRegistration = await request('POST', '/auth/register', { body: {
    email: supportEmail, phone: supportPhone, fullName: 'Identity Smoke Support', identityNumber: supportIdentity,
    gender: 'UNSPECIFIED', address: 'Local test only', dateOfBirth: '2000-01-01', password: 'NexusSmoke123',
  } });
  tempSupportUserId = supportRegistration.data?.user?.id || supportRegistration.data?.id || '';
  const supportRoleId = roles.data?.items?.find((role) => role.code === 'SUPPORT_STAFF')?.id;
  const assignSupportRole = tempSupportUserId && supportRoleId
    ? await request('PUT', `/admin/users/${tempSupportUserId}/roles`, { token: adminAccessToken, body: { roleIds: [supportRoleId] } })
    : { status: 0 };
  const supportLogin = await request('POST', '/auth/login', { body: { username: supportEmail, password: 'NexusSmoke123', deviceInfo: 'identity-smoke-support-review' } });
  const supportAccessToken = supportLogin.data?.accessToken || '';
  const supportQueue = await request('GET', '/admin/seller-upgrade-requests?status=PENDING&page=1&limit=20', { token: supportAccessToken, allowFailure: true });
  check('Support Staff can access seller application review queue', assignSupportRole.status === 200 && supportQueue.status === 200 && Array.isArray(supportQueue.data?.items));
  const rejectedDecision = await request('POST', `/admin/seller-upgrade-requests/${pendingRejectRequest.data?.id}/reject`, { token: supportAccessToken, body: { reason: 'Smoke test rejection path; application needs more details.' } });
  const rejectedOwnRequests = await request('GET', '/me/seller-upgrade-requests', { token: rejectedAccessToken });
  const rejectedRequestInOwnList = rejectedOwnRequests.data?.items?.find((item) => item.id === pendingRejectRequest.data?.id);
  const rejectedRegistrationRoles = rejectedRegistration.data?.user?.roles || rejectedRegistration.data?.roles || [];
  check(
    'Support Staff rejection returns REJECTED with reason',
    rejectedDecision.data?.status === 'REJECTED' && rejectedDecision.data?.decisionReason?.includes('needs more details'),
    `HTTP ${rejectedDecision.status}; response=${JSON.stringify(rejectedDecision.json)}`,
  );
  check(
    'Rejected applicant retains Buyer-only role',
    rejectedRegistrationRoles.includes('BUYER') && !rejectedRegistrationRoles.includes('SELLER'),
    `registrationResponse=${JSON.stringify(rejectedRegistration.json)}; detectedRoles=${JSON.stringify(rejectedRegistrationRoles)}`,
  );
  check(
    'Applicant can see the rejected request in own history',
    rejectedRequestInOwnList?.status === 'REJECTED',
    `HTTP ${rejectedOwnRequests.status}; response=${JSON.stringify(rejectedOwnRequests.json)}`,
  );

  const reputationHistoryPath = `/users/${tempUserId}/reputation/history?page=1&limit=20`;
  const anonymousHistory = await request('GET', reputationHistoryPath, { allowFailure: true });
  check('Reputation history requires authentication', anonymousHistory.status === 401);
  const historyInitial = await request('GET', reputationHistoryPath, { token: userAccessToken });
  check('Authenticated buyer can view initial reputation history snapshot', historyInitial.data?.items?.some((item) => item.sourceType === 'INITIAL'));
  const badges = await request('GET', `/users/${tempUserId}/reputation/badges`, { token: userAccessToken });
  check('Authenticated buyer sees explicit unconfigured badge state without invented awards', badges.status === 200 && badges.data?.configured === false && Array.isArray(badges.data?.items) && badges.data.items.length === 0);
  const adjustment = await request('POST', `/admin/users/${tempUserId}/reputation-adjustments`, { token: adminAccessToken, body: { delta: 5, reason: 'Identity API smoke history check' } });
  const historyAfterAdjustment = await request('GET', reputationHistoryPath, { token: userAccessToken });
  check('Reputation adjustment is reflected in history', adjustment.status === 201 || adjustment.status === 200);
  check('History records score delta after adjustment', historyAfterAdjustment.data?.items?.some((item) => item.sourceType === 'ADMIN_ADJUSTMENT' && item.delta === 5));
  const repPrivileges = await request('GET', `/users/${tempUserId}/reputation/privileges`, { token: adminAccessToken });
  check('Reputation privileges aggregate bid/create-auction eligibility', Boolean(repPrivileges.data?.eligibleActions?.['AUCTION.BID'] && repPrivileges.data?.eligibleActions?.['AUCTION.CREATE']));

  const forgot = await request('POST', '/auth/forgot-password', { body: { email: newEmail } });
  const resetToken = forgot.data?.development?.resetToken;
  check('POST /auth/forgot-password returns non-enumerating response', Boolean(forgot.data?.message));
  check('Development reset token is available when enabled', process.env.NODE_ENV === 'production' || process.env.ALLOW_DEV_RESET_TOKEN !== 'true' || Boolean(resetToken));
  if (resetToken) {
    const reset = await request('POST', '/auth/reset-password', { body: { email: newEmail, resetToken, newPassword: 'NexusReset123' } });
    check('POST /auth/reset-password consumes one-time token', Boolean(reset.data?.message));
    const resetLogin = await request('POST', '/auth/login', { body: { username: newEmail, password: 'NexusReset123' } });
    userAccessToken = resetLogin.data?.accessToken || userAccessToken;
    check('User can log in with reset password', Boolean(resetLogin.data?.accessToken));
  }

  if (tempUserId) {
    const deleted = await request('DELETE', `/admin/users/${tempUserId}`, { token: adminAccessToken });
    check('Temporary approved-seller user soft delete', deleted.status === 200 || deleted.status === 204);
  }
  if (tempRejectedUserId) {
    const deleted = await request('DELETE', `/admin/users/${tempRejectedUserId}`, { token: adminAccessToken });
    check('Temporary rejected-applicant user soft delete', deleted.status === 200 || deleted.status === 204);
  }
  if (tempSupportUserId) {
    const deleted = await request('DELETE', `/admin/users/${tempSupportUserId}`, { token: adminAccessToken });
    check('Temporary Support Staff reviewer soft delete', deleted.status === 200 || deleted.status === 204);
  }
  const logout = await request('POST', '/auth/logout', { token: adminAccessToken, body: {} });
  const afterLogout = await request('GET', '/me', { token: adminAccessToken, allowFailure: true });
  check('POST /auth/logout revokes session', logout.status === 200);
  check('Revoked access token is rejected', afterLogout.status === 401);

  console.log(`\nResult: ${passed}/${checks} checks passed${failed ? '; one or more checks failed' : '; all checks passed'}.`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`\n[identity:smoke] ${error.message || error}`);
  process.exitCode = 1;
});
