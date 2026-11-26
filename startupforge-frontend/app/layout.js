import './globals.css'
import './kit.css'
import { AuthProvider } from '../components/AuthProvider'

export const metadata = {
  title: 'StartupForge — Simulate Before You Build',
  description: 'Run a startup before you risk a rupee: AI customers, AI investors, real unit economics, and daily founder drills.',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  )
}
