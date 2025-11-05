/**
 * 🔐 Módulo de Autenticação
 * Gerencia login, logout e verificação de tokens
 */

class AuthModule {
    constructor() {
        this.token = localStorage.getItem('token');
        this.currentUser = null;
        console.log('🔐 Auth Module inicializado');
    }

    async login(username, password) {
        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ username, password })
            });

            const data = await response.json();

            if (data.success) {
                this.token = data.data.token;
                this.currentUser = data.data.user;
                localStorage.setItem('token', this.token);
                // Garantir entrada na sala do usuário para tempo real
                if (window.socketModule && typeof window.socketModule.joinUserRoom === 'function') {
                    window.socketModule.joinUserRoom(this.currentUser.id);
                }
                
                console.log('✅ Login realizado com sucesso');
                return { success: true, user: this.currentUser };
            } else {
                console.log('❌ Login falhou:', data.message);
                return { success: false, message: data.message };
            }
        } catch (error) {
            console.error('❌ Erro no login:', error);
            return { success: false, message: 'Erro de conexão' };
        }
    }

    async verifyToken() {
        if (!this.token) {
            return { success: false, message: 'Token não encontrado' };
        }

        try {
            const response = await fetch('/api/auth/verify', {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                this.currentUser = data.user;
                return { success: true, user: this.currentUser };
            } else {
                this.logout();
                return { success: false, message: 'Token inválido' };
            }
        } catch (error) {
            console.error('Erro ao verificar token:', error);
            return { success: false, message: 'Erro de verificação' };
        }
    }

    logout() {
        localStorage.removeItem('token');
        this.token = null;
        this.currentUser = null;
        console.log('🚪 Logout realizado');
    }

    getToken() {
        return this.token;
    }

    getCurrentUser() {
        return this.currentUser;
    }

    isAuthenticated() {
        return !!this.token && !!this.currentUser;
    }
}

// Instância global
window.auth = new AuthModule();

console.log('🔐 Auth Module carregado');


