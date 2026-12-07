/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file QRConfirmationViews.swift
 * @description QR confirmation and verification views including
 *              ConfirmQRInfoView, QRInfoRow, and VerifyingView.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - Confirm QR Info View
struct ConfirmQRInfoView: View {
    @ObservedObject var viewModel: SetupViewModel

    var body: some View {
        VStack(spacing: 30) {
            Spacer()

            Text("Is this you?")
                .font(.system(size: 40, weight: .medium, design: .rounded))
                .foregroundColor(.white)
                .multilineTextAlignment(.center)

            if let errorMessage = viewModel.errorMessage, viewModel.currentStep == .confirmQRInfo {
                Text(errorMessage)
                    .font(.system(size: 20, weight: .medium, design: .rounded))
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 30)
            } else {
                Text("Confirm this is your information:")
                    .font(.system(size: 20, weight: .medium, design: .rounded))
                    .foregroundStyle(.cyan.opacity(0.8))
                    .multilineTextAlignment(.center)
            }

            Spacer()

            // Info display card
            if let qrData = viewModel.scannedQRData {
                VStack(alignment: .leading, spacing: 16) {
                    // Build full name with middle initial if available
                    let fullName: String = {
                        if let middleName = qrData.student.middleName, !middleName.isEmpty,
                           let middleInitial = middleName.first {
                            return "\(qrData.student.firstName) \(middleInitial). \(qrData.student.lastName)"
                        } else {
                            return "\(qrData.student.firstName) \(qrData.student.lastName)"
                        }
                    }()

                    QRInfoRow(label: "Name", value: fullName)
                    QRInfoRow(label: "Grade", value: qrData.student.gradeLevel)
                    QRInfoRow(label: "School", value: qrData.schoolName)
                }
                .padding(24)
                .background(Color.white.opacity(0.1))
                .cornerRadius(16)
                .padding(.horizontal, 30)
            }

            Spacer()

            if viewModel.isLoading && viewModel.currentStep == .confirmQRInfo {
                ProgressView()
                    .tint(.white)
                    .scaleEffect(1.5)
            } else {
                VStack(spacing: 16) {
                    Button {
                        viewModel.confirmAndVerify()
                    } label: {
                        Text("Yes, that's me!")
                    }
                    .buttonStyle(.borderedProminent)
                    .font(.headline.bold())
                    .controlSize(.large)
                    .tint(.green)

                    Button {
                        viewModel.goBackToQRScanner()
                    } label: {
                        Text("No, scan again")
                    }
                    .font(.headline)
                    .foregroundColor(.white.opacity(0.7))
                    .controlSize(.large)
                }
            }

            Spacer().frame(height: 100)
        }
        .padding(.horizontal, 30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
    }
}

struct QRInfoRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .top) {
            Text(label)
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.7))
            Spacer()
            Text(value)
                .font(.system(size: 18, weight: .medium, design: .rounded))
                .foregroundColor(.white)
                .bold()
                .multilineTextAlignment(.trailing)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Verifying View
struct VerifyingView: View {
    @ObservedObject var viewModel: SetupViewModel

    var body: some View {
        VStack(spacing: 30) {
            Spacer()
            Spacer()

            ProgressView()
                .progressViewStyle(CircularProgressViewStyle(tint: .white))
                .scaleEffect(2.0)

            Text("Verifying...")
                .font(.system(size: 40, weight: .medium, design: .rounded))
                .foregroundColor(.white)
                .multilineTextAlignment(.center)

            if let errorMessage = viewModel.errorMessage, viewModel.currentStep == .verifying {
                Text(errorMessage)
                    .font(.system(size: 18, weight: .medium, design: .rounded))
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 30)
            } else {
                Text("Please wait while we verify your information...")
                    .font(.system(size: 20, weight: .medium, design: .rounded))
                    .foregroundStyle(.cyan.opacity(0.8))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 30)
            }

            Spacer()
            Spacer()
            Spacer().frame(height: 100)
        }
        .padding(.horizontal, 30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
    }
}

struct QRConfirmationViews_Previews: PreviewProvider {
    static var previews: some View {
        ConfirmQRInfoView(viewModel: SetupViewModel(appServices: AppServices(), onSetupCompleteAction: {}))
    }
}
