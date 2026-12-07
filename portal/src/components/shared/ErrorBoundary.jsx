/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ErrorBoundary.jsx
 * @description React Error Boundary - catches component errors and displays fallback UI
 * @module portal/components/shared/ErrorBoundary
 */

import React from 'react';
import { Button, Result } from 'antd';

/**
 * Error Boundary component that catches JavaScript errors in child components
 * and displays a fallback UI instead of crashing the entire app.
 *
 * @class ErrorBoundary
 * @extends React.Component
 */
class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, errorInfo) {
        // Log error to console in development
        if (process.env.NODE_ENV === 'development') {
            console.error('ErrorBoundary caught an error:', error, errorInfo);
        }
        // TODO: Send to error reporting service in production
    }

    handleRetry = () => {
        this.setState({ hasError: false, error: null });
    };

    render() {
        if (this.state.hasError) {
            return (
                <div style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    minHeight: '100vh',
                    padding: 24
                }}>
                    <Result
                        status="error"
                        title="Something went wrong"
                        subTitle="An unexpected error occurred. Please try again."
                        extra={[
                            <Button
                                type="primary"
                                key="retry"
                                onClick={this.handleRetry}
                            >
                                Try Again
                            </Button>,
                            <Button
                                key="home"
                                onClick={() => window.location.href = '/'}
                            >
                                Go to Home
                            </Button>
                        ]}
                    />
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
