import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ApiError,
  apiRequest,
  clearCsrfToken,
  setCsrfToken,
  setUnauthorizedHandler,
} from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [serviceError, setServiceError] = useState(null);
  const [sessionMessage, setSessionMessage] = useState('');
  const userRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    setUnauthorizedHandler((error) => {
      // Only clear state and notify when transitioning from an authenticated session,
      // preventing duplicate state updates or redirect loops on concurrent 401 responses.
      clearCsrfToken();
      if (userRef.current) {
        userRef.current = null;
        setUser(null);
        setSessionMessage(
          error?.code === 'INVALID_SESSION'
            ? 'Your session has expired. Please sign in again.'
            : 'Your session is no longer active. Please sign in again.'
        );
      }
    });

    return () => {
      setUnauthorizedHandler(null);
    };
  }, []);

  const restoreSession = useCallback(async () => {
    setLoading(true);
    setServiceError(null);
    try {
      const data = await apiRequest('/api/auth/me');
      setCsrfToken(data.csrfToken);
      setUser(data.user);
      setSessionMessage('');
    } catch (error) {
      clearCsrfToken();
      setUser(null);
      if (error instanceof ApiError && (error.status === 503 || error.status === 0)) {
        setServiceError(error);
      } else {
        setServiceError(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const register = useCallback(async ({ name, email, password, role = 'donor' }) => {
    const data = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name, email, password, role },
    });
    setCsrfToken(data.csrfToken);
    setUser(data.user);
    setServiceError(null);
    setSessionMessage('');
    return data.user;
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setCsrfToken(data.csrfToken);
    setUser(data.user);
    setServiceError(null);
    setSessionMessage('');
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      clearCsrfToken();
      userRef.current = null;
      setUser(null);
      setSessionMessage('');
    }
  }, []);

  const clearSessionMessage = useCallback(() => {
    setSessionMessage('');
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      serviceError,
      sessionMessage,
      isAuthenticated: Boolean(user),
      register,
      login,
      logout,
      restoreSession,
      clearSessionMessage,
    }),
    [
      user,
      loading,
      serviceError,
      sessionMessage,
      register,
      login,
      logout,
      restoreSession,
      clearSessionMessage,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return context;
}
