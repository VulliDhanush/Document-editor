import React, { useContext, useState } from 'react';
import { AuthProvider, AuthContext } from './context/AuthContext';
import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import EditorPage from './pages/EditorPage';

const AppContent = () => {
  const { user, loading } = useContext(AuthContext);
  const [selectedDocId, setSelectedDocId] = useState(null);

  if (loading) {
    return (
      <div 
        style={{ 
          display: 'flex', 
          height: '100vh', 
          width: '100vw', 
          alignItems: 'center', 
          justifyContent: 'center', 
          backgroundColor: 'var(--bg-primary)',
          color: 'var(--text-secondary)',
          fontFamily: 'var(--font-main)'
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ marginBottom: '10px', color: '#ffffff' }}>CollabWrite</h2>
          <p>Restoring your collaborative workspace session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  if (selectedDocId) {
    return (
      <EditorPage 
        documentId={selectedDocId} 
        onBack={() => setSelectedDocId(null)} 
      />
    );
  }

  return <Dashboard onSelectDocument={setSelectedDocId} />;
};

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
