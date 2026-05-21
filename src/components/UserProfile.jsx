import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext.jsx';
import './UserProfile.css';

const UserProfile = () => {
  const { user, logout } = useAuth();
  const [showDropdown, setShowDropdown] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleLogout = async () => {
    try {
      setLoading(true);
      await logout();
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setLoading(false);
    }
  };

  const toggleDropdown = () => {
    setShowDropdown(!showDropdown);
  };

  return (
    <div className="user-profile">
      <div className="user-avatar" onClick={toggleDropdown}>
        {user?.photoURL ? (
          <img 
            src={user.photoURL} 
            alt={user.displayName || 'User'} 
            className="avatar-image"
          />
        ) : (
          <div className="avatar-placeholder">
            {user?.displayName?.charAt(0) || user?.email?.charAt(0) || 'U'}
          </div>
        )}
        <span className="dropdown-arrow">▼</span>
      </div>

      {showDropdown && (
        <div className="user-dropdown">
          <div className="user-info">
            <div className="user-name">
              {user?.displayName || 'User'}
            </div>
            <div className="user-email">
              {user?.email}
            </div>
          </div>
          
          <div className="dropdown-divider"></div>
          
          <button 
            className="logout-btn"
            onClick={handleLogout}
            disabled={loading}
          >
            {loading ? (
              <div className="loading-spinner"></div>
            ) : (
              <>
                <span>🚪</span>
                Sign Out
              </>
            )}
          </button>
        </div>
      )}

      {/* Backdrop to close dropdown when clicking outside */}
      {showDropdown && (
        <div 
          className="dropdown-backdrop" 
          onClick={() => setShowDropdown(false)}
        />
      )}
    </div>
  );
};

export default UserProfile;
