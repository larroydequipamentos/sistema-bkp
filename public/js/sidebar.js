// Função para carregar o menu lateral em qualquer página
async function loadSidebar() {
    try {
        const response = await fetch('/components/sidebar.html');
        const sidebarHTML = await response.text();
        
        // Inserir o HTML do sidebar
        const sidebarContainer = document.getElementById('sidebar-placeholder');
        if (sidebarContainer) {
            sidebarContainer.innerHTML = sidebarHTML;
            console.log('✅ Menu lateral carregado com sucesso');
        } else {
            console.error('❌ Container #sidebar-placeholder não encontrado');
        }
    } catch (error) {
        console.error('❌ Erro ao carregar menu lateral:', error);
    }
}

// Função para inicializar o sidebar após carregamento
function initializeSidebar() {
    // Carregar informações do usuário
    loadUserInfo();
    
    // Marcar página atual como ativa
    setActivePage();
}

function loadUserInfo() {
    try {
        const token = localStorage.getItem('token');
        if (token) {
            const payload = JSON.parse(atob(token.split('.')[1]));
            const userName = payload.username || 'Admin';
            const userNameElement = document.getElementById('userName');
            if (userNameElement) {
                userNameElement.textContent = userName;
            }
        }
    } catch (error) {
        console.log('Erro ao carregar informações do usuário:', error);
        const userNameElement = document.getElementById('userName');
        if (userNameElement) {
            userNameElement.textContent = 'Admin';
        }
    }
}

function setActivePage() {
    // Remover todas as classes active
    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.remove('active');
    });
    
    // Determinar página atual e marcar como ativa
    const currentPage = window.location.pathname;
    
    if (currentPage === '/' || currentPage === '/index.html') {
        document.getElementById('nav-conversas')?.classList.add('active');
    } else if (currentPage === '/flows.html') {
        document.getElementById('nav-fluxo-mensagens')?.classList.add('active');
    }
}

function showTab(tabName) {
    console.log('Navegando para aba:', tabName);
    
    switch(tabName) {
        case 'conversas':
            window.location.href = '/';
            break;
        case 'fluxo-leads':
            alert('Página Fluxo - Leads em desenvolvimento');
            break;
        case 'fluxo-mensagens':
            window.location.href = '/flows.html';
            break;
        case 'fluxo-sequencia':
            alert('Página Fluxo - Sequência em desenvolvimento');
            break;
        case 'status':
            alert('Página Status em desenvolvimento');
            break;
        default:
            console.log('Aba não reconhecida:', tabName);
    }
}

function logout() {
    if (confirm('Tem certeza que deseja sair?')) {
        localStorage.removeItem('token');
        window.location.href = '/';
    }
}

// Auto-carregar o sidebar quando o script for incluído
document.addEventListener('DOMContentLoaded', async function() {
    await loadSidebar();
    setTimeout(initializeSidebar, 200);
});


