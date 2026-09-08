/**
 * Token Manager - Client Side
 * Handles automatic token refresh and storage
 * 
 * Features:
 * - Stores access token and refresh token
 * - Automatically refreshes token before expiry
 * - Handles token refresh failures
 * - Provides token retrieval for API calls
 */

class TokenManager {
    constructor() {
        this.accessToken = null;
        this.refreshToken = true;
        // this.refreshToken = null;
        this.accessTokenExpiry = null;
        this.refreshTokenExpiry = null;
        this.refreshInterval = null;
        this.refreshThreshold = 600000; // Refresh 10 minutes before expiry
        
        this.loadTokens();
        this.startAutoRefresh();
    }

    /**
     * Set tokens from login response
     */
    setTokens(accessToken, accessTokenExpiry) {
        this.accessToken = accessToken;
        // this.refreshToken = refreshToken;
        this.accessTokenExpiry = accessTokenExpiry * 1000; // Convert to ms
        // this.refreshTokenExpiry = refreshTokenExpiry * 1000;

        this.saveTokens();
        this.startAutoRefresh();

        // console.log('[TokenManager] Tokens set successfully');
    }

    /**
     * Save tokens to localStorage
     */
    saveTokens() {
        localStorage.setItem('access_token', this.accessToken || '');
        // localStorage.setItem('refresh_token', this.refreshToken || '');
        localStorage.setItem('access_token_expiry', this.accessTokenExpiry || '');
        // localStorage.setItem('refresh_token_expiry', this.refreshTokenExpiry || '');
    }

    /**
     * Load tokens from localStorage
     */
    loadTokens() {
        this.accessToken = localStorage.getItem('access_token') || null;
        // this.refreshToken = localStorage.getItem('refresh_token') || null;
        this.accessTokenExpiry = parseInt(localStorage.getItem('access_token_expiry')) || null;
        // this.refreshTokenExpiry = parseInt(localStorage.getItem('refresh_token_expiry')) || null;
        this.refreshToken = true;
    }

    /**
     * Get current access token
     */
    getAccessToken() {
        return this.accessToken;
    }

    /**
     * Get current refresh token
     */
    // getRefreshToken() {
    //     return this.refreshToken;
    // }

    /**
     * Check if access token exists and is not expired
     */
    hasValidAccessToken() {
        if(!this.accessToken) {
            return false;
        }

        if(!this.accessTokenExpiry) {
            return false;
        }

        return Date.now() < this.accessTokenExpiry;
    }

    /**
     * Check if refresh token exists and is not expired
     */
    hasValidRefreshToken() {
    return true;
}

    /**
     * Get time remaining for access token (in ms)
     */
    getAccessTokenTimeRemaining() {
        if(!this.accessTokenExpiry) {
            return 0;
        }

        const remaining = this.accessTokenExpiry - Date.now();
        return remaining > 0 ? remaining : 0;
    }

    /**
     * Refresh access token using refresh token
     */
    async refreshAccessToken() {
        if(!this.hasValidRefreshToken()) {
            console.warn('[TokenManager] Refresh token not valid, cannot refresh');
            this.clearTokens();
            this.handleTokenExpiry();
            return false;
        }

        try {
            // console.log('[TokenManager] Refreshing access token...');

            const response = await fetch(new URL('api/refresh-token.php', document.baseURI).href, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        branch_id: this.getBranchId(),
        salon_id: this.getSalonId()
    })
});

            if(!response.ok) {
                console.error('[TokenManager] Token refresh failed with status:', response.status);
                if(response.status === 401) {
                    this.clearTokens();
                    this.handleTokenExpiry();
                    return false;
                }
            }

            if (!response.ok) {

    if (response.status === 401) {

        this.clearTokens();
        this.handleTokenExpiry();

    }

    return false;

}

            const data = await response.json();

            if(data.status && data.data) {
                this.accessToken = data.data.access_token;
                this.accessTokenExpiry = data.data.access_token_expiry * 1000;
                this.saveTokens();

                // console.log('[TokenManager] Token refreshed successfully');
                return true;
            } else {
                console.error('[TokenManager] Token refresh failed:', data.message);
                this.clearTokens();
                this.handleTokenExpiry();
                return false;
            }
        } catch(error) {
            // console.error('[TokenManager] Error refreshing token:', error);
            return false;
        }
    }

    /**
     * Start automatic token refresh
     */
    startAutoRefresh() {
        // Clear existing interval
        if(this.refreshInterval) {
            clearInterval(this.refreshInterval);
        }

        if(!this.hasValidAccessToken() || !this.hasValidRefreshToken()) {
            return;
        }

        // Check every 30 seconds
        this.refreshInterval = setInterval(() => {
            const timeRemaining = this.getAccessTokenTimeRemaining();

            if(timeRemaining < this.refreshThreshold && timeRemaining > 0) {
                // console.log('[TokenManager] Token expiring soon, refreshing...');
                this.refreshAccessToken();
            } else if (timeRemaining <= 0) {

    console.warn('[TokenManager] Access Token expired. Trying Refresh Token...');

    this.refreshAccessToken().then((success) => {

        if (!success) {

            console.warn('[TokenManager] Refresh Token also failed.');

            this.clearTokens();
            this.handleTokenExpiry();

        }

    });

}
        }, 30000);

        // console.log('[TokenManager] Auto-refresh started');
    }

    /**
     * Stop automatic token refresh
     */
    stopAutoRefresh() {
        if(this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = null;
        }
        // console.log('[TokenManager] Auto-refresh stopped');
    }

    /**
     * Clear all tokens
     */
    clearTokens() {
        this.accessToken = null;
        this.refreshToken = null;
        this.accessTokenExpiry = null;
        this.refreshTokenExpiry = null;

        localStorage.removeItem('access_token');
        // localStorage.removeItem('refresh_token');
        localStorage.removeItem('access_token_expiry');
        // localStorage.removeItem('refresh_token_expiry');

        this.stopAutoRefresh();

        // console.log('[TokenManager] Tokens cleared');
    }

    /**
     * Handle token expiry - redirect to login or show message
     */
    handleTokenExpiry() {
        console.warn('[TokenManager] Session expired');

        // Dispatch event for other parts of app to handle
        const event = new CustomEvent('tokenExpired', {
            detail: {
                message: 'Your session has expired. Please login again.',
                timestamp: new Date()
            }
        });
        window.dispatchEvent(event);

        // Redirect to login after 2 seconds
        setTimeout(() => {
            window.location.href = new URL('html/pages/auths/auth-login-v3.php?message=Session expired. Please login again.', document.baseURI).href;
        }, 2000);
    }

    /**
     * Get token info (decode without verification)
     */
    getTokenInfo() {
        if(!this.accessToken) {
            return null;
        }

        try {
            const parts = this.accessToken.split('.');
            if(parts.length !== 3) {
                return null;
            }

            const payload = JSON.parse(atob(parts[1]));
            return payload;
        } catch(error) {
            // console.error('[TokenManager] Error decoding token:', error);
            return null;
        }
    }

    /**
     * Get user data from token
     */
    getUserData() {
        const tokenInfo = this.getTokenInfo();
        if(!tokenInfo || !tokenInfo.data) {
            return null;
        }

        return tokenInfo.data;
    }

    /**
     * Get user role from token
     */
    getUserRole() {
        const userData = this.getUserData();
        return userData ? userData.role : null;
    }

    /**
     * Get user ID from token
     */
    getUserId() {
        const userData = this.getUserData();
        return userData ? userData.user_id : null;
    }

    /**
     * Get salon ID from token
     */
    getSalonId() {
        const userData = this.getUserData();
        return userData ? userData.salon_id : null;
    }

    /**
     * Get branch ID from token. This is read from the verified JWT payload
     * only - never from localStorage - because the backend is the source
     * of truth for which branch is currently authorized for this session.
     */
    getBranchId() {
        const userData = this.getUserData();
        return userData ? (userData.branch_id ?? null) : null;
    }

    /**
     * Check if user is authenticated
     */
    isAuthenticated() {
        return this.hasValidAccessToken();
    }

    /**
     * Get authorization header for API calls
     */
    getAuthorizationHeader() {
        if(this.hasValidAccessToken()) {
            return {
                'Authorization': `Bearer ${this.accessToken}`
            };
        }
        return {};
    }
}

// Global instance
const tokenManager = new TokenManager();

/**
 * Helper function for API calls with auto-refresh
 */
async function apiCall(url, options = {}) {
    // Add token to headers
    options.headers = options.headers || {};
    options.credentials = 'include';
    const authHeader = tokenManager.getAuthorizationHeader();
    Object.assign(options.headers, authHeader);

    try {
        let response = await fetch(url, options);

        // If 401, try refreshing token and retry
        if(response.status === 401 && tokenManager.hasValidRefreshToken()) {
            // console.log('[apiCall] Got 401, attempting token refresh...');
            const refreshed = await tokenManager.refreshAccessToken();

            if(refreshed) {
                // Retry request with new token
                const newAuthHeader = tokenManager.getAuthorizationHeader();
                options.headers = options.headers || {};
                Object.assign(options.headers, newAuthHeader);
                response = await fetch(url, options);
            }
        }

        return response;
    } catch(error) {
        // console.error('[apiCall] Error:', error);
        throw error;
    }
}

function clearStoredAuthData() {
    localStorage.removeItem('access_token');
    localStorage.removeItem('access_token_expiry');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('refresh_token_expiry');
    localStorage.removeItem('role');
    localStorage.removeItem('username');
    localStorage.removeItem('email');
    localStorage.removeItem('salon_id');
    localStorage.removeItem('selected_salon');
    localStorage.removeItem('branch_id');

    document.cookie = 'access_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    document.cookie = 'refresh_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    document.cookie = 'token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';

    if(typeof tokenManager !== 'undefined') {
        tokenManager.clearTokens();
    }
}

/**
 * Clears server-side refresh state first so the HttpOnly refresh cookie
 * is actually removed, then clears browser storage and redirects.
 */
async function performLogout() {
    const accessToken = localStorage.getItem('access_token') || '';

    try {
        const headers = { 'Content-Type': 'application/json' };
        if(accessToken) {
            headers.Authorization = 'Bearer ' + accessToken;
        }

        await fetch(new URL('api/logout.php', document.baseURI).href, {
            method: 'POST',
            credentials: 'include',
            headers: headers
        });
    } catch (error) {
        console.warn('[TokenManager] Server logout failed:', error);
    } finally {
        clearStoredAuthData();
        window.location.href = new URL('html/pages/auths/auth-login-v3.php', document.baseURI).href;
    }
}

/**
 * Runs on every page (token-manager.js is now included everywhere):
 * - shows the logged-in user's username in the header
 * - makes every "Sign out" link actually log the user out
 */
document.addEventListener('DOMContentLoaded', function () {
    const username = localStorage.getItem('username');
    const email = localStorage.getItem('email');

    if(username) {
        document.querySelectorAll('.js-header-username, .js-header-fullname').forEach(function (el) {
            el.textContent = username;
        });

        const initials = username
            .trim()
            .split(/\s+/)
            .map(function (part) { return part.charAt(0).toUpperCase(); })
            .slice(0, 2)
            .join('');

        document.querySelectorAll('.js-header-initials').forEach(function (el) {
            el.textContent = initials || username.charAt(0).toUpperCase();
        });
    }

    if(email) {
        document.querySelectorAll('.js-header-email').forEach(function (el) {
            el.textContent = email;
        });
    }

    // Super Admin only: replace the standard "Account Setting" menu item
    // with "Create Account" and point it to the registration view.
    // All other roles keep the normal Account Setting option unchanged.
    try {
        const role = String(
            (typeof tokenManager !== 'undefined' && tokenManager.getUserRole)
                ? (tokenManager.getUserRole() || '')
                : (localStorage.getItem('role') || '')
        ).trim().toLowerCase();

        if (role === 'super_admin') {
            const registerUrl = new URL(
                'html/pages/auths/auth-login-v3.php?view=register',
                document.baseURI
            ).href;

            document.querySelectorAll('.link-list li').forEach(function (li) {
                const link = li.querySelector('a');
                if (!link) return;

                const label = (link.textContent || '').trim().replace(/\s+/g, ' ').toLowerCase();

                if (label === 'account setting' || label === 'account settings') {
                    link.href = registerUrl;
                    link.setAttribute('aria-label', 'Create Account');

                    const span = link.querySelector('span');
                    if (span) {
                        span.textContent = 'Create Account';
                    } else {
                        link.textContent = 'Create Account';
                    }
                }
            });
        }
    } catch (e) {
        console.warn('[TokenManager] Could not update Super Admin account menu:', e);
    }

    // Profile page (user-profile-regular.html) specific fields
    if(username) {
        var fullnameEl = document.getElementById('profile-fullname-display');
        if(fullnameEl) fullnameEl.textContent = username;

        var displayNameEl = document.getElementById('profile-displayname-value');
        if(displayNameEl) displayNameEl.textContent = username;

        var sidebarNameEl = document.getElementById('profile-sidebar-fullname');
        if(sidebarNameEl) sidebarNameEl.textContent = username;

        var sidebarInitialsEl = document.getElementById('profile-sidebar-initials');
        if(sidebarInitialsEl) {
            var initials2 = username.trim().split(/\s+/).map(function (p) { return p.charAt(0).toUpperCase(); }).slice(0, 2).join('');
            sidebarInitialsEl.textContent = initials2 || username.charAt(0).toUpperCase();
        }

        var fullnameInput = document.querySelector('[data-js-profile-fullname-input]');
        if(fullnameInput) fullnameInput.value = username;
    }

    if(email) {
        var emailDisplayEl = document.getElementById('profile-email-display');
        if(emailDisplayEl) emailDisplayEl.textContent = email;

        var sidebarEmailEl = document.getElementById('profile-sidebar-email');
        if(sidebarEmailEl) sidebarEmailEl.textContent = email;
    }

    document.querySelectorAll('.js-logout-btn').forEach(function (el) {
        el.addEventListener('click', function (e) {
            e.preventDefault();
            performLogout();
        });
    });
});